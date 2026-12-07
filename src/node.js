// Nodo WillkaCoin: API HTTP + red P2P entre nodos.
// - Difunde bloques sueltos (no la cadena entera) y transacciones.
// - Si recibe un bloque que no encaja, se sincroniza con quien se lo mandó.
// - Adopta la cadena válida con más trabajo, sin reescribir bloques finales.
// - Mina en paralelo en todos los núcleos sin bloquear la API.
// Solo usa módulos nativos de Node.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('./config');
const Blockchain = require('./blockchain');
const Block = require('./block');
const { difficultyOf } = require('./pow');
const { formatUnits } = require('./units');
const { isValidAddress } = require('./crypto');

const MAX_BODY = 20 * 1024 * 1024;
const MAX_PEERS = 50;
const MAX_SYNC_BLOCKS = 100_000; // tope por ronda de sincronización (protege la memoria ante peers maliciosos)
const RATE_LIMIT_GET_PER_MIN = 1200;
const SYNC_PAGE = 500; // bloques por tanda al sincronizar
const RATE_LIMIT_PER_MIN = 120; // peticiones POST por IP y minuto
const EXPLORER_HTML = path.join(__dirname, 'explorer.html');
const LOGO = path.join(__dirname, '..', 'assets', 'willkacoin-logo-256.png');
const TOCAPU_ART = path.join(__dirname, '..', 'site', 'wallet', 'tocapu-art.js');
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);

const httpError = (status, message) => Object.assign(new Error(message), { status });

// host:      interfaz donde escucha. 127.0.0.1 = solo este PC; 0.0.0.0 = abierto a internet.
// publicUrl: la dirección con la que otros nodos te encuentran (p.ej. https://node.willkacoin.com).
// mineToken: clave para usar POST /mine. En un nodo público sin clave, minar por API queda desactivado.
// autoMine:  dirección WKA que recibe las recompensas si el nodo mina continuamente.
function startNode({ port = cfg.DEFAULT_PORT, host = '127.0.0.1', publicUrl, peers = [], dataFile, mineToken = null, autoMine = null, log = console.log } = {}) {
  const bc = Blockchain.load(dataFile);
  const peerSet = new Set(peers.filter(Boolean));
  // 127.0.0.1 y no "localhost": algunos navegadores (Brave, Chrome) prueban primero IPv6 (::1)
  const self = (publicUrl || `http://127.0.0.1:${port}`).replace(/\/$/, '');
  const isPublic = !LOOPBACK.has(host);
  const save = () => bc.save(dataFile);
  const hits = new Map();
  let cancelMining = null;
  let miningQueue = Promise.resolve();
  let stopped = false;

  if (autoMine && !isValidAddress(autoMine)) throw new Error('La dirección para --minar no es una dirección WKA válida');

  function rateLimit(req, limit = RATE_LIMIT_PER_MIN, bucket = 'post') {
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
    const key = bucket + ':' + ip;
    const now = Date.now();
    const entry = hits.get(key) || { count: 0, since: now };
    if (now - entry.since > 60_000) Object.assign(entry, { count: 0, since: now });
    entry.count++;
    hits.set(key, entry);
    if (hits.size > 50_000) hits.clear(); // la tabla de IPs no crece sin límite
    if (entry.count > limit && !LOOPBACK.has(ip) && ip !== '::ffff:127.0.0.1') throw httpError(429, 'Demasiadas peticiones: espera un minuto');
  }

  function checkMinePermission(req) {
    if (mineToken) {
      const given = Buffer.from(String(req.headers['x-wka-token'] || ''));
      const expected = Buffer.from(mineToken);
      if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) throw httpError(403, 'Token de minería incorrecto');
    } else if (isPublic) {
      throw httpError(403, 'Minar por API está desactivado en este nodo público (inícialo con --token-minar)');
    }
  }

  async function post(url, body) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-wka-peer': self, 'x-wka-chain': cfg.CHAIN_ID },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  const broadcast = (route, body, except) => Promise.all([...peerSet].filter((p) => p !== except).map((p) => post(p + route, body)));

  // Cuando la punta de la cadena cambia, el minado en curso queda obsoleto
  function tipChanged() {
    if (cancelMining) cancelMining();
  }

  // Sincronización por partes: solo se descargan los bloques que faltan, en tandas.
  const syncing = new Set();
  async function syncWith(peer) {
    if (syncing.has(peer)) return;
    syncing.add(peer);
    const get = (route, ms = 15000) =>
      fetch(peer + route, { signal: AbortSignal.timeout(ms) }).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status} en ${route}`);
        return r.json();
      });
    try {
      const info = await get('/info');
      if (info.chainId !== cfg.CHAIN_ID) return log(`⚠️  ${peer} pertenece a otra red (${info.chainId}): ignorado`);
      if (BigInt(info.totalWork) <= Blockchain.totalWork(bc.chain)) return;
      // 1) Punto de bifurcación: se comparan hashes solo dentro de la ventana de finalidad
      const start = Math.max(0, bc.chain.length - cfg.MAX_REORG_DEPTH - 1);
      const theirs = await get(`/hashes?desde=${start}&cantidad=${cfg.MAX_REORG_DEPTH + 2}`);
      let fork = start;
      while (fork - start < theirs.length && fork < bc.chain.length && bc.chain[fork].hash === theirs[fork - start]) fork++;
      if (fork === start && start > 0) throw new Error('su cadena se separa de la nuestra antes de la ventana de finalidad (rechazada)');
      // 2) Descarga de los bloques que faltan, en tandas
      const fetched = [];
      for (let from = fork; from <= info.height; from += SYNC_PAGE) {
        const page = await get(`/blocks/range?desde=${from}&cantidad=${SYNC_PAGE}`, 60000);
        if (!page.length) break;
        fetched.push(...page);
        if (fetched.length >= MAX_SYNC_BLOCKS) break; // el resto llega en la siguiente ronda
      }
      if (!fetched.length) return;
      // 3) Si solo nos faltaban bloques, se agregan uno a uno; si había bifurcación, se reemplaza esa parte
      if (fork === bc.chain.length) {
        for (const b of fetched) bc.addBlock(b);
      } else if (!bc.replaceChain([...bc.chain.slice(0, fork), ...fetched])) {
        return;
      }
      save();
      tipChanged();
      log(`🔄 Sincronizado con ${peer}: altura ${bc.height} (${fetched.length} bloques recibidos)`);
    } catch (e) {
      log(`⚠️  No se pudo sincronizar con ${peer}: ${e.message}`);
    } finally {
      syncing.delete(peer);
    }
  }

  // Mina un bloque en paralelo; las peticiones se encolan para no minar dos a la vez
  function mineOne(miner) {
    const job = miningQueue.then(async () => {
      let block;
      try {
        block = await bc.mineAsync(miner, (cancel) => (cancelMining = cancel));
      } finally {
        cancelMining = null;
      }
      save();
      log(`⛏️  Bloque #${block.index} minado (${block.transactions.length} tx, dificultad ${difficultyOf(block.target).toFixed(2)})`);
      broadcast('/blocks', { block });
      return block;
    });
    miningQueue = job.catch(() => {});
    return job;
  }

  async function autoMineLoop() {
    log(`⛏️  Minado continuo activado → recompensas a ${autoMine}`);
    while (!stopped) {
      try {
        await mineOne(autoMine);
      } catch (e) {
        if (!e.cancelled) {
          log(`⚠️  Error minando: ${e.message}`);
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    }
  }

  const tocapusOf = (address) =>
    [...bc.state.tocapus].filter(([, t]) => t.owner === address).sort((a, b) => a[0] - b[0]).map(([id, t]) => ({ id, ...t, kind: Blockchain.tocapuKind(id) }));

  const blockSummary = (b) => ({
    index: b.index,
    hash: b.hash,
    timestamp: b.timestamp,
    difficulty: difficultyOf(b.target),
    txCount: b.transactions.length,
    miner: b.transactions[0]?.type === 'coinbase' ? b.transactions[0].to : null,
    confirmations: bc.confirmations(b.index),
  });

  const toWka = (units) => (units / 1e8).toFixed(8).replace(/\.?0+$/, '');
  const supplyNumbers = () => ({ circulating: toWka(bc.state.supply), total: toWka(bc.state.supply), max: toWka(cfg.MAX_SUPPLY) });
  const SUPPLY_TEXT = { '/supply/circulating': 'circulating', '/supply/total': 'total', '/supply/max': 'max' };

  const routes = {
    'GET /info': () => ({ ...bc.info(), network: cfg.NETWORK, chainId: cfg.CHAIN_ID, peers: peerSet.size, mining: Boolean(cancelMining), tocapuMinerPieces: cfg.TOCAPU_MINER_PIECES }),
    // Cadena completa: solo para redes pequeñas; los nodos usan /hashes y /blocks/range
    'GET /chain': () => {
      if (bc.chain.length > 5000) throw httpError(413, 'Cadena demasiado grande: usa /blocks/range?desde=N&cantidad=500');
      return { chain: bc.chain };
    },
    'GET /hashes': (_, __, ___, q) => {
      const from = Math.max(0, Number(q.get('desde')) || 0);
      const n = Math.min(5000, Math.max(1, Number(q.get('cantidad')) || 1000));
      return bc.chain.slice(from, from + n).map((b) => b.hash);
    },
    'GET /blocks/range': (_, __, ___, q) => {
      const from = Math.max(0, Number(q.get('desde')) || 0);
      const n = Math.min(SYNC_PAGE, Math.max(1, Number(q.get('cantidad')) || SYNC_PAGE));
      return bc.chain.slice(from, from + n);
    },
    // Suministro para agregadores de precios (CoinGecko, CoinMarketCap, CoinPaprika)
    'GET /supply': () => ({
      ticker: cfg.TICKER || 'WKA',
      height: bc.height,
      decimals: 8,
      circulating: supplyNumbers().circulating,
      total: supplyNumbers().total,
      max: supplyNumbers().max,
      units: { circulating: bc.state.supply, total: bc.state.supply, max: cfg.MAX_SUPPLY },
      note: 'Montos en WKA. Las quemas de Tocapus salen de circulación. Endpoints de texto plano: /supply/circulating, /supply/total, /supply/max',
    }),
    // Depósitos para exchanges: transacciones de una dirección a partir de un bloque, en orden ascendente.
    // Recorre como máximo 2.000 bloques por petición; sigue con ?desde=<siguiente>.
    'GET /address/:address/txs': ({ address }, __, ___, q) => {
      if (!isValidAddress(address)) throw httpError(400, 'Dirección inválida');
      const from = Math.max(0, Number(q.get('desde')) || 0);
      const to = Math.min(bc.chain.length, from + 2000);
      const txs = [];
      for (let i = from; i < to; i++) {
        for (const tx of bc.chain[i].transactions) {
          if (tx.from === address || tx.to === address) {
            txs.push({ block: i, blockHash: bc.chain[i].hash, timestamp: bc.chain[i].timestamp, confirmations: bc.confirmations(i), final: bc.isFinal(i), direction: tx.to === address ? 'in' : 'out', ...tx.toJSON() });
          }
        }
      }
      return { address, from, next: to < bc.chain.length ? to : null, height: bc.height, finalityDepth: cfg.MAX_REORG_DEPTH, transactions: txs };
    },
    'GET /mempool': () => ({ mempool: bc.mempool }),
    'GET /peers': () => ({ peers: [...peerSet] }),
    'GET /validate': () => Blockchain.isValidChain(bc.chain),
    'GET /block/:index': ({ index }) => {
      const block = bc.chain[Number(index)];
      if (!block) throw httpError(404, 'Bloque no encontrado');
      return { ...block, merkleRoot: block.merkleRoot(), confirmations: bc.confirmations(block.index), final: bc.isFinal(block.index) };
    },
    'GET /blocks/latest': () => bc.chain.slice(-20).reverse().map(blockSummary),
    // Encabezados para wallets ligeras: ?desde=N (máx. 2000 por petición)
    'GET /headers': (_, __, ___, query) => {
      const from = Math.max(0, Number(query.get('desde')) || 0);
      return bc.chain.slice(from, from + 2000).map((b) => b.header());
    },
    'GET /address/:address': ({ address }) => {
      const txs = [];
      for (let i = bc.chain.length - 1; i >= 0 && txs.length < 100; i--) {
        for (const tx of bc.chain[i].transactions) {
          if (tx.from === address || tx.to === address) {
            txs.push({ block: i, timestamp: bc.chain[i].timestamp, confirmations: bc.confirmations(i), ...tx.toJSON() });
          }
        }
      }
      const pending = bc.mempool.filter((tx) => tx.from === address || tx.to === address).map((tx) => ({ block: null, confirmations: 0, ...tx.toJSON() }));
      return {
        address,
        balance: bc.getBalance(address),
        available: bc.availableBalance(address),
        nextNonce: bc.nextNonce(address),
        tocapus: tocapusOf(address),
        claimedTocapu: bc.state.claimed.has(address),
        transactions: [...pending, ...txs],
      };
    },
    // Tocapus Génesis: la colección completa (máx. 1.111 piezas) y cada pieza
    'GET /tocapus': () => ({
      ...bc.info().tocapus,
      height: bc.height,
      items: [...bc.state.tocapus].sort((a, b) => a[0] - b[0]).map(([id, t]) => ({ id, ...t, kind: Blockchain.tocapuKind(id) })),
    }),
    'GET /tocapu/:id': ({ id }) => {
      const n = Number(id);
      const t = bc.state.tocapus.get(n);
      if (!t) throw httpError(404, `El Tocapu #${id} todavía no existe`);
      return { id: n, ...t, kind: Blockchain.tocapuKind(n), minerPieces: cfg.TOCAPU_MINER_PIECES };
    },
    'GET /tx/:id': ({ id }) => {
      const found = bc.findTransaction(id);
      if (!found) throw httpError(404, 'Transacción no encontrada');
      return { ...found, confirmations: bc.confirmations(found.block), final: bc.isFinal(found.block) };
    },
    // Prueba Merkle: demuestra que una transacción está en un bloque sin descargar el bloque
    'GET /proof/:id': ({ id }) => {
      const found = bc.findTransaction(id);
      if (!found || found.block == null) throw httpError(404, 'Transacción no confirmada');
      const block = bc.chain[found.block];
      return { txId: id, header: block.header(), branch: block.merkleProof(id), confirmations: bc.confirmations(found.block) };
    },
    'GET /balance/:address': ({ address }) => ({
      address,
      balance: bc.getBalance(address),
      available: bc.availableBalance(address),
      nextNonce: bc.nextNonce(address),
      formatted: formatUnits(bc.getBalance(address)),
    }),

    'POST /transactions': async (_, body, req) => {
      const tx = bc.addTransaction(body);
      save();
      broadcast('/transactions', tx, req.headers['x-wka-peer']);
      log(`📨 Transacción ${tx.id.slice(0, 12)}… ${formatUnits(tx.amount)}`);
      return tx;
    },
    'POST /mine': async (_, body, req) => {
      checkMinePermission(req);
      if (!isValidAddress(body.miner)) throw httpError(400, 'Falta "miner": la dirección WKA que recibe la recompensa');
      return mineOne(body.miner);
    },
    // Un peer anuncia un bloque nuevo
    'POST /blocks': async (_, body, req) => {
      const peer = req.headers['x-wka-peer'];
      if (req.headers['x-wka-chain'] && req.headers['x-wka-chain'] !== cfg.CHAIN_ID) throw httpError(400, 'Otra red');
      const block = Block.from(body.block || {});
      if (bc.chain[block.index]?.hash === block.hash) return { accepted: false, known: true };
      if (block.index === bc.chain.length && block.previousHash === bc.latest.hash) {
        bc.addBlock(block);
        save();
        tipChanged();
        log(`📦 Bloque #${block.index} recibido`);
        broadcast('/blocks', { block }, peer);
        return { accepted: true };
      }
      // No encaja con nuestra punta: puede que nos falten bloques o que haya un fork
      if (peer && /^https?:\/\//.test(peer) && block.index >= bc.chain.length) syncWith(peer.replace(/\/$/, ''));
      return { accepted: false, syncing: true };
    },
    'POST /chain': async (_, body) => {
      const replaced = bc.replaceChain(body.chain || []);
      if (replaced) {
        save();
        tipChanged();
        log(`🔄 Cadena reemplazada por una con más trabajo (altura ${bc.height})`);
      }
      return { replaced, height: bc.height };
    },
    'POST /peers': async (_, body, req) => {
      const url = String(body.url || '').replace(/\/$/, '');
      if (!/^https?:\/\/[^/]+$/.test(url)) throw httpError(400, 'URL de peer inválida');
      if (url !== self && !peerSet.has(url)) {
        if (peerSet.size >= MAX_PEERS) throw httpError(429, 'Este nodo ya tiene el máximo de peers');
        peerSet.add(url);
        log(`🤝 Nuevo peer: ${url}`);
        if (!req.headers['x-wka-peer']) post(url + '/peers', { url: self }); // conexión bidireccional
        await syncWith(url);
      }
      return { peers: [...peerSet] };
    },
  };

  function match(method, pathname) {
    for (const [key, handler] of Object.entries(routes)) {
      const [m, pattern] = key.split(' ');
      if (m !== method) continue;
      const a = pattern.split('/');
      const b = pathname.split('/');
      if (a.length !== b.length) continue;
      const params = {};
      if (a.every((part, i) => (part.startsWith(':') ? ((params[part.slice(1)] = decodeURIComponent(b[i])), true) : part === b[i]))) {
        return { handler, params };
      }
    }
    return null;
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (c) => {
        data += c;
        if (data.length > MAX_BODY) reject(httpError(413, 'Cuerpo demasiado grande'));
      });
      req.on('end', () => {
        try {
          resolve(data ? JSON.parse(data) : {});
        } catch {
          reject(httpError(400, 'JSON inválido'));
        }
      });
      req.on('error', reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, obj) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
      res.end(JSON.stringify(obj, null, 2));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST' });
        return res.end();
      }
      if (req.method === 'GET' && (pathname === '/' || pathname === '/explorador')) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(EXPLORER_HTML));
      }
      if (req.method === 'GET' && pathname === '/tocapu-art.js' && fs.existsSync(TOCAPU_ART)) {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'max-age=3600' });
        return res.end(fs.readFileSync(TOCAPU_ART));
      }
      if (req.method === 'GET' && pathname === '/logo.png' && fs.existsSync(LOGO)) {
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=86400' });
        return res.end(fs.readFileSync(LOGO));
      }
      if (req.method === 'POST') rateLimit(req);
      else rateLimit(req, RATE_LIMIT_GET_PER_MIN, 'get');
      // Texto plano (un solo número), como lo piden los agregadores de precios
      const supplyKey = req.method === 'GET' && SUPPLY_TEXT[pathname.replace(/\/$/, '')];
      if (supplyKey) {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'max-age=60' });
        return res.end(supplyNumbers()[supplyKey]);
      }
      const found = match(req.method, pathname.replace(/\/$/, '') || '/');
      if (!found) return send(404, { error: 'Ruta no encontrada' });
      const body = req.method === 'POST' ? await readBody(req) : {};
      send(200, await found.handler(found.params, body, req, url.searchParams));
    } catch (e) {
      send(e.status || 400, { error: e.message });
    }
  });

  return new Promise((resolve) => {
    server.listen(port, host, async () => {
      log(`🪙 Nodo WillkaCoin [${cfg.NETWORK}] escuchando en ${host}:${port} (altura ${bc.height})`);
      log(`   Dirección pública: ${self}   Explorador: ${self}/`);
      if (isPublic && !publicUrl) log('⚠️  Nodo abierto a la red sin --url: los otros nodos no sabrán cómo encontrarte.');
      if (isPublic && !mineToken) log('🔒 Minar por API desactivado (usa --token-minar para activarlo con clave).');
      for (const p of peerSet) {
        post(p + '/peers', { url: self });
        await syncWith(p);
      }
      if (autoMine) autoMineLoop();
      resolve({
        server,
        blockchain: bc,
        close: () => {
          stopped = true;
          tipChanged();
          return new Promise((r) => server.close(r));
        },
      });
    });
  });
}

module.exports = { startNode };
