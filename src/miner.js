// Minería en paralelo con worker_threads: usa todos los núcleos del procesador
// y no bloquea el nodo (la API y la red siguen respondiendo mientras se mina).
//
// Los hilos se crean UNA sola vez y se reutilizan para cada bloque. Crear y destruir
// hilos en cada bloque agota la memoria virtual del sistema tras decenas de miles de bloques.
const { Worker, isMainThread, parentPort } = require('worker_threads');
const os = require('os');
const crypto = require('crypto');

if (!isMainThread) {
  // Hilo minero: recibe trabajos { id, prefix, target, start, step } y prueba nonces
  // start, start+step, ... en tandas, revisando entre tandas si llegó otro trabajo.
  let job = null;
  let running = false;
  const work = () => {
    const j = job;
    if (!j) { running = false; return; }
    for (let i = 0; i < 50_000; i++) {
      const hash = crypto.createHash('sha256').update(j.prefix + j.nonce).digest('hex');
      if (hash <= j.target) {
        parentPort.postMessage({ id: j.id, nonce: j.nonce, hash });
        if (job === j) job = null;
        running = false;
        return;
      }
      j.nonce += j.step;
    }
    setImmediate(work); // deja pasar los mensajes (nuevo trabajo o parada)
  };
  parentPort.on('message', (m) => {
    job = m.stop ? null : { ...m, nonce: m.start };
    if (job && !running) { running = true; setImmediate(work); }
  });
  return;
}

let pool = [];
let current = null; // { id, resolve, reject }
let nextId = 1;

function finish(fn) {
  const c = current;
  current = null;
  for (const w of pool) { w.postMessage({ stop: true }); w.unref(); }
  if (c) fn(c);
}

function resetPool(err) {
  const old = pool;
  pool = [];
  for (const w of old) w.terminate().catch(() => {});
  finish((c) => c.reject(err));
}

function getPool(threads) {
  if (pool.length === threads) return pool;
  if (pool.length) resetPool(new Error('Cambio de hilos'));
  for (let i = 0; i < threads; i++) {
    const w = new Worker(__filename);
    w.unref(); // en reposo no impide que el proceso termine
    w.on('message', (m) => {
      if (!current || m.id !== current.id) return; // respuesta de un trabajo viejo
      finish((c) => c.resolve(m));
    });
    w.on('error', (e) => resetPool(e));
    w.on('exit', (code) => { if (pool.includes(w)) resetPool(new Error(`Hilo minero terminó (código ${code})`)); });
    pool.push(w);
  }
  return pool;
}

// Mina un bloque en paralelo. Devuelve { promise, cancel }.
function mineParallel(block, threads = Math.max(1, os.cpus().length - 1)) {
  const Block = require('./block');
  const prefix = Block.headerPrefix(block, block.merkleRoot());
  if (current) finish((c) => c.reject(Object.assign(new Error('Minado reemplazado'), { cancelled: true })));
  const workers = getPool(threads);
  const id = nextId++;
  let cancel;
  const promise = new Promise((resolve, reject) => {
    current = { id, resolve, reject };
    cancel = () => {
      if (!current || current.id !== id) return;
      finish((c) => c.reject(Object.assign(new Error('Minado cancelado (llegó un bloque nuevo)'), { cancelled: true })));
    };
    workers.forEach((w, i) => { w.ref(); w.postMessage({ id, prefix, target: block.target, start: i, step: threads }); });
  }).then((m) => {
    block.nonce = m.nonce;
    block.hash = m.hash;
    return block;
  });
  return { promise, cancel };
}

module.exports = { mineParallel };
