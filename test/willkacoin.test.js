// Las pruebas corren en regtest: minado instantáneo, mismas reglas de validación.
process.env.WKA_NETWORK = 'regtest';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const cfg = require('../src/config');
const Blockchain = require('../src/blockchain');
const Block = require('../src/block');
const Transaction = require('../src/transaction');
const Wallet = require('../src/wallet');
const { isValidAddress } = require('../src/crypto');
const { toUnits, formatUnits } = require('../src/units');
const { startNode } = require('../src/node');

const clone = (x) => JSON.parse(JSON.stringify(x));
const WKA = cfg.UNIT;
const FEE = cfg.MIN_FEE;

test('el génesis es determinista y la cadena nueva es válida', () => {
  assert.strictEqual(new Blockchain().latest.hash, new Blockchain().latest.hash);
  assert.ok(Blockchain.isValidChain(new Blockchain().chain).valid);
});

test('direcciones con checksum', () => {
  const w = Wallet.create();
  assert.ok(isValidAddress(w.address));
  const typo = w.address.slice(0, 10) + (w.address[10] === 'a' ? 'b' : 'a') + w.address.slice(11);
  assert.ok(!isValidAddress(typo));
});

test('unidades sin errores de coma flotante', () => {
  assert.strictEqual(toUnits('0.1') + toUnits('0.2'), toUnits('0.3'));
  assert.strictEqual(toUnits('1.5'), 150_000_000);
  assert.strictEqual(formatUnits(150_000_000), '1.5 WKA');
  assert.throws(() => toUnits('1.123456789'));
  assert.throws(() => toUnits('-1'));
});

test('minar da 50 WKA y las transferencias pagan comisión al minero', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  const beto = Wallet.create();
  const minero = Wallet.create();
  bc.mine(ana.address);
  assert.strictEqual(bc.getBalance(ana.address), 50 * WKA);

  bc.addTransaction(ana.createTransaction(beto.address, 10 * WKA, toUnits('0.5'), 0));
  bc.addTransaction(ana.createTransaction(beto.address, 5 * WKA, toUnits('0.5'), 1));
  bc.mine(minero.address);

  assert.strictEqual(bc.getBalance(ana.address), 34 * WKA);
  assert.strictEqual(bc.getBalance(beto.address), 15 * WKA);
  assert.strictEqual(bc.getBalance(minero.address), 51 * WKA);
  assert.strictEqual(bc.state.supply, 100 * WKA);
  assert.strictEqual(bc.mempool.length, 0);
});

test('rechaza saldo insuficiente, incluso sumando pendientes', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  const beto = Wallet.create();
  bc.mine(ana.address);
  assert.throws(() => bc.addTransaction(ana.createTransaction(beto.address, 51 * WKA, FEE, 0)), /insuficiente/);
  bc.addTransaction(ana.createTransaction(beto.address, 30 * WKA, FEE, 0));
  assert.throws(() => bc.addTransaction(ana.createTransaction(beto.address, 30 * WKA, FEE, 1)), /insuficiente/);
});

test('rechaza firmas falsas y transacciones alteradas', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  const ladron = Wallet.create();
  bc.mine(ana.address);

  const tx = clone(ana.createTransaction(ladron.address, 1 * WKA, FEE, 0));
  tx.amount = 50 * WKA; // alterar después de firmar
  assert.throws(() => bc.addTransaction(tx), /Firma inválida/);

  // El ladrón firma con su clave pero pone a Ana como remitente
  const fake = new Transaction({ from: ana.address, to: ladron.address, amount: WKA, fee: FEE, nonce: 0 });
  fake.publicKey = ladron.publicKey;
  fake.signature = require('../src/crypto').sign(fake.payload(), ladron.privateKey);
  assert.throws(() => bc.addTransaction(fake), /no corresponde/);
});

test('rechaza repetir una transacción ya confirmada (replay)', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  const beto = Wallet.create();
  bc.mine(ana.address);
  const tx = ana.createTransaction(beto.address, 10 * WKA, FEE, 0);
  bc.addTransaction(tx);
  bc.mine(beto.address);
  assert.throws(() => bc.addTransaction(clone(tx)));
});

test('detecta una cadena manipulada', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  const beto = Wallet.create();
  bc.mine(ana.address);
  bc.addTransaction(ana.createTransaction(beto.address, 10 * WKA, FEE, 0));
  bc.mine(ana.address);

  const tampered = clone(bc.chain);
  tampered[2].transactions[1].amount = 40 * WKA;
  assert.ok(!Blockchain.isValidChain(tampered).valid);

  const greedy = clone(bc.chain);
  greedy[1].transactions[0].amount = 1000 * WKA; // minero se paga de más y vuelve a minar
  const b = Block.from(greedy[1]).mine();
  greedy[1] = clone(b);
  assert.match(Blockchain.isValidChain(greedy).error, /enlaza|más de lo permitido/);
});

test('la cadena con más trabajo gana; la más corta se ignora', () => {
  const a = new Blockchain();
  const b = new Blockchain();
  const w = Wallet.create();
  a.mine(w.address);
  b.mine(w.address);
  b.mine(w.address);
  assert.strictEqual(a.replaceChain(clone(b.chain)), true);
  assert.strictEqual(a.height, 2);
  assert.strictEqual(b.replaceChain(clone(new Blockchain().chain)), false);
});

test('halving de la recompensa', () => {
  assert.strictEqual(Blockchain.blockReward(1), 50 * WKA);
  assert.strictEqual(Blockchain.blockReward(cfg.HALVING_INTERVAL), 50 * WKA);
  assert.strictEqual(Blockchain.blockReward(cfg.HALVING_INTERVAL + 1), 25 * WKA);
  assert.strictEqual(Blockchain.blockReward(cfg.HALVING_INTERVAL * 64 + 1), 0);
  assert.strictEqual(Blockchain.blockReward(0), 0);
});

test('guardar y cargar revalida el archivo', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wka-')), 'chain.json');
  const bc = new Blockchain();
  bc.mine(Wallet.create().address);
  bc.save(file);
  assert.strictEqual(Blockchain.load(file).height, 1);
  const blocksFile = Blockchain.storagePaths(file).blocks;
  const lines = fs.readFileSync(blocksFile, 'utf8').trim().split('\n');
  const b1 = JSON.parse(lines[1]);
  b1.transactions[0].amount = 999 * WKA;
  lines[1] = JSON.stringify(b1);
  fs.writeFileSync(blocksFile, lines.join('\n') + '\n');
  assert.throws(() => Blockchain.load(file));
});

test('almacenamiento: cada bloque se agrega al final, sin reescribir el archivo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-st-'));
  const file = path.join(dir, 'chain.json');
  const blocksFile = Blockchain.storagePaths(file).blocks;
  const bc = new Blockchain();
  const w = Wallet.create().address;
  bc.mine(w);
  bc.save(file);
  const first = fs.readFileSync(blocksFile, 'utf8');
  bc.mine(w);
  bc.mine(w);
  bc.save(file);
  const after = fs.readFileSync(blocksFile, 'utf8');
  assert.ok(after.startsWith(first), 'lo ya guardado no se toca');
  assert.strictEqual(after.trim().split('\n').length, 4);
  // Reinicio: carga y sigue agregando
  const again = Blockchain.load(file);
  assert.strictEqual(again.height, 3);
  again.mine(w);
  again.save(file);
  assert.strictEqual(Blockchain.load(file).height, 4);
});

test('almacenamiento: se recupera si el equipo se apagó mientras escribía', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wka-cr-')), 'chain.json');
  const blocksFile = Blockchain.storagePaths(file).blocks;
  const bc = new Blockchain();
  const w = Wallet.create().address;
  bc.mine(w);
  bc.mine(w);
  bc.save(file);
  fs.appendFileSync(blocksFile, '{"index":3,"timestamp":17'); // línea cortada a la mitad
  const loaded = Blockchain.load(file);
  assert.strictEqual(loaded.height, 2);
  loaded.mine(w);
  loaded.save(file); // reescribe limpio
  assert.strictEqual(Blockchain.load(file).height, 3);
});

test('almacenamiento: migra el formato antiguo de un solo archivo', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wka-mg-')), 'chain.json');
  const bc = new Blockchain();
  bc.mine(Wallet.create().address);
  fs.writeFileSync(file, JSON.stringify(bc.toJSON()));
  const loaded = Blockchain.load(file);
  assert.strictEqual(loaded.height, 1);
  loaded.save(file);
  assert.ok(fs.existsSync(Blockchain.storagePaths(file).blocks));
  assert.strictEqual(Blockchain.load(file).height, 1);
});

test('almacenamiento: tras una reorganización el archivo queda correcto', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wka-ro-')), 'chain.json');
  const a = new Blockchain();
  const b = new Blockchain();
  a.mine(Wallet.create().address);
  a.save(file);
  for (let i = 0; i < 3; i++) b.mine(Wallet.create().address);
  assert.ok(a.replaceChain(clone(b.chain)));
  a.save(file);
  const loaded = Blockchain.load(file);
  assert.strictEqual(loaded.height, 3);
  assert.strictEqual(loaded.latest.hash, b.latest.hash);
});

test('dos nodos se sincronizan por la red', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-net-'));
  const quiet = () => {};
  const n1 = await startNode({ port: 39101, dataFile: path.join(dir, 'a.json'), log: quiet });
  const n2 = await startNode({ port: 39102, peers: ['http://localhost:39101'], dataFile: path.join(dir, 'b.json'), log: quiet });
  try {
    const ana = Wallet.create();
    const beto = Wallet.create();
    const post = (port, route, body) =>
      fetch(`http://localhost:${port}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

    await post(39101, '/mine', { miner: ana.address });
    await new Promise((r) => setTimeout(r, 600));
    assert.strictEqual(n2.blockchain.height, 1);

    // Transacción enviada al nodo 2 se difunde al nodo 1, que la mina
    await post(39102, '/transactions', ana.createTransaction(beto.address, 7 * WKA, FEE, 0));
    await new Promise((r) => setTimeout(r, 600));
    assert.strictEqual(n1.blockchain.mempool.length, 1);
    await post(39101, '/mine', { miner: ana.address });
    await new Promise((r) => setTimeout(r, 600));
    assert.strictEqual(n2.blockchain.getBalance(beto.address), 7 * WKA);
  } finally {
    await n1.close();
    await n2.close();
  }
});

test('las wallets se guardan cifradas y exigen la contraseña correcta', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-w-'));
  const w = Wallet.create();
  assert.throws(() => w.save(dir, 'corta', '1234'), /al menos 8/);
  w.save(dir, 'ana', 'contraseña-segura');
  const raw = fs.readFileSync(path.join(dir, 'ana.json'), 'utf8');
  assert.ok(!raw.includes(w.privateKey), 'la clave privada no debe aparecer en el archivo');
  assert.strictEqual(Wallet.readAddress(dir, 'ana'), w.address);
  assert.throws(() => Wallet.load(dir, 'ana'), /falta la contraseña/);
  assert.throws(() => Wallet.load(dir, 'ana', 'otra-clave-mala'), /incorrecta/);
  assert.strictEqual(Wallet.load(dir, 'ana', 'contraseña-segura').address, w.address);
});

test('nodo: explorador, rutas nuevas y protección de minado', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-tok-'));
  const n = await startNode({ port: 39103, dataFile: path.join(dir, 'c.json'), mineToken: 'clave-secreta', log: () => {} });
  try {
    const base = 'http://localhost:39103';
    const miner = Wallet.create().address;
    const mine = (token) =>
      fetch(base + '/mine', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-wka-token': token } : {}) }, body: JSON.stringify({ miner }) });
    assert.strictEqual((await mine()).status, 403);
    assert.strictEqual((await mine('mala')).status, 403);
    assert.strictEqual((await mine('clave-secreta')).status, 200);
    const html = await (await fetch(base + '/')).text();
    assert.match(html, /Explorador WillkaCoin/);
    const latest = await (await fetch(base + '/blocks/latest')).json();
    assert.strictEqual(latest[0].index, 1);
    const addr = await (await fetch(base + '/address/' + miner)).json();
    assert.strictEqual(addr.balance, 50 * WKA);
    assert.strictEqual(addr.transactions.length, 1);
    // Suministro para agregadores de precios y depósitos para exchanges
    assert.strictEqual(await (await fetch(base + '/supply/circulating')).text(), '50');
    assert.strictEqual(await (await fetch(base + '/supply/max')).text(), '21000000');
    const supply = await (await fetch(base + '/supply')).json();
    assert.strictEqual(supply.units.circulating, 50 * WKA);
    const deps = await (await fetch(base + '/address/' + miner + '/txs?desde=0')).json();
    assert.strictEqual(deps.transactions.length, 1);
    assert.strictEqual(deps.transactions[0].direction, 'in');
    assert.strictEqual(deps.next, null);
    assert.strictEqual((await fetch(base + '/address/WKAmala/txs')).status, 400);
  } finally {
    await n.close();
  }
});

const { difficultyOf } = require('../src/pow');

test('las direcciones empiezan con WKA', () => {
  assert.match(Wallet.create().address, /^WKA[0-9a-f]{48}$/);
});

test('rechaza transacciones sin la comisión mínima (antispam)', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  const beto = Wallet.create();
  bc.mine(ana.address);
  assert.throws(() => bc.addTransaction(ana.createTransaction(beto.address, WKA, 0, 0)), /comisión mínima/);
});

test('LWMA: la dificultad sigue a la velocidad real de la red, bloque a bloque', () => {
  const { lwma, toBig } = require('../src/pow');
  const T = 10_000;
  const base = '0000ffff' + 'f'.repeat(56);
  const make = (solvetime) => Array.from({ length: 61 }, (_, i) => ({ timestamp: i * solvetime, target: base }));
  const ratio = (t) => Number((toBig(base) * 1000n) / toBig(t)) / 1000; // >1 = más difícil
  assert.ok(Math.abs(ratio(lwma(make(T), T)) - 1) < 0.01, 'a la velocidad objetivo no cambia');
  assert.ok(Math.abs(ratio(lwma(make(T / 4), T)) - 4) < 0.05, 'bloques 4x más rápidos → 4x más difícil');
  assert.ok(Math.abs(ratio(lwma(make(T * 2), T)) - 0.5) < 0.01, 'bloques 2x más lentos → la mitad de difícil');
  assert.ok(ratio(lwma(make(1), T)) <= 10.01, 'nunca más de ~10x de golpe');
});

test('rechaza bloques con un target distinto al que exige la red', () => {
  const bc = new Blockchain();
  const w = Wallet.create().address;
  bc.mine(w);
  const forged = clone(bc.chain);
  forged.push(clone(new Block({ index: 2, timestamp: Date.now() + 1, transactions: [Transaction.coinbase(w, 50 * WKA, 2)], previousHash: bc.latest.hash, target: '00ff' + 'f'.repeat(60) }).mine()));
  assert.match(Blockchain.isValidChain(forged).error, /dificultad incorrecta/);
});

test('rechaza timestamps anteriores a la mediana de los últimos bloques', () => {
  const bc = new Blockchain();
  const w = Wallet.create().address;
  bc.mine(w);
  bc.mine(w);
  const old = new Block({ index: 3, timestamp: cfg.GENESIS_TIMESTAMP + 1, transactions: [Transaction.coinbase(w, 50 * WKA, 3)], previousHash: bc.latest.hash, target: bc.latest.target }).mine();
  assert.throws(() => bc.addBlock(old), /timestamp inválido/);
});

test('el minero prioriza las comisiones más altas respetando el orden de cada remitente', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  const beto = Wallet.create();
  const carla = Wallet.create();
  bc.mine(ana.address);
  bc.mine(beto.address);
  bc.addTransaction(ana.createTransaction(carla.address, WKA, FEE, 0));
  bc.addTransaction(ana.createTransaction(carla.address, WKA, toUnits('1'), 1)); // paga mucho, pero va después de la nonce 0
  bc.addTransaction(beto.createTransaction(carla.address, WKA, toUnits('0.5'), 0));
  const { included } = bc.selectTransactions();
  assert.deepStrictEqual(included.map((t) => [t.from === ana.address ? 'ana' : 'beto', t.nonce]), [['beto', 0], ['ana', 0], ['ana', 1]]);
});

test('migra wallets antiguas QURI… al prefijo WKA sin pedir contraseña', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-mig-'));
  const w = Wallet.create();
  w.save(dir, 'vieja', 'contraseña-segura');
  const file = path.join(dir, 'vieja.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.address = 'QURI' + w.address.slice(3) + 'x';
  fs.writeFileSync(file, JSON.stringify(data));
  assert.strictEqual(Wallet.readAddress(dir, 'vieja'), w.address);
  assert.strictEqual(Wallet.load(dir, 'vieja', 'contraseña-segura').address, w.address);
  assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).legacyAddress.startsWith('QURI'));
});


test('anti-replay: una transacción firmada en regtest no vale en otra red', () => {
  const { execFileSync } = require('child_process');
  const ana = Wallet.create();
  const tx = ana.createTransaction(Wallet.create().address, WKA, FEE, 0);
  assert.doesNotThrow(() => Transaction.from(clone(tx)).validateStructure());
  const script = `const T=require(${JSON.stringify(path.join(__dirname, '..', 'src', 'transaction.js'))});
    try { T.from(JSON.parse(process.argv[1])).validateStructure(); console.log('valida'); } catch (e) { console.log(e.message); }`;
  for (const red of ['main', 'test']) {
    const out = execFileSync(process.execPath, ['-e', script, JSON.stringify(tx)], { env: { ...process.env, WKA_NETWORK: red } }).toString().trim();
    assert.strictEqual(out, 'Firma inválida', `en ${red} debería rechazarse`);
  }
});

test('notas en los pagos: van firmadas y tienen límite', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  const beto = Wallet.create();
  bc.mine(ana.address);
  const tx = ana.createTransaction(beto.address, WKA, FEE, 0, 'Factura 123 — gracias 🙌');
  bc.addTransaction(tx);
  bc.mine(ana.address);
  assert.strictEqual(bc.findTransaction(tx.id).tx.memo, 'Factura 123 — gracias 🙌');
  const altered = clone(tx);
  altered.memo = 'Factura 999';
  assert.throws(() => Transaction.from(altered).validateStructure(), /Firma inválida/);
  assert.throws(() => ana.createTransaction(beto.address, WKA, FEE, 1, 'x'.repeat(81)).validateStructure(), /nota/);
});

test('pruebas Merkle: una wallet ligera verifica un pago sin el bloque completo', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  bc.mine(ana.address);
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(bc.addTransaction(ana.createTransaction(Wallet.create().address, WKA, FEE, i)).id);
  const block = bc.mine(ana.address);
  const root = block.merkleRoot();
  for (const id of [block.transactions[0].id, ...ids]) assert.ok(Block.verifyMerkleProof(id, block.merkleProof(id), root));
  const fake = 'f'.repeat(64);
  assert.ok(!Block.verifyMerkleProof(fake, block.merkleProof(ids[0]), root));
});

test('finalidad: ningún atacante puede reescribir más de 100 bloques', () => {
  const honest = new Blockchain();
  const attacker = new Blockchain();
  const h = Wallet.create().address;
  const a = Wallet.create().address;
  for (let i = 0; i < cfg.MAX_REORG_DEPTH + 5; i++) honest.mine(h);
  for (let i = 0; i < cfg.MAX_REORG_DEPTH + 10; i++) attacker.mine(a); // cadena secreta más larga
  assert.throws(() => honest.replaceChain(clone(attacker.chain)), /reescribir/);
  assert.strictEqual(honest.getBalance(h), (cfg.MAX_REORG_DEPTH + 5) * 50 * WKA);
  assert.ok(honest.isFinal(1));
  assert.ok(!honest.isFinal(honest.height));
});

test('minado en paralelo en todos los núcleos', async () => {
  const bc = new Blockchain();
  const w = Wallet.create().address;
  const block = await bc.mineAsync(w);
  assert.strictEqual(block.index, 1);
  assert.ok(block.hasValidProof());
  assert.strictEqual(bc.getBalance(w), 50 * WKA);
});

test('nodo: pruebas Merkle, encabezados y estado de confirmación por API', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-api-'));
  const n = await startNode({ port: 39104, dataFile: path.join(dir, 'd.json'), log: () => {} });
  try {
    const base = 'http://localhost:39104';
    const ana = Wallet.create();
    const post = (route, body) => fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    await post('/mine', { miner: ana.address });
    const tx = await post('/transactions', ana.createTransaction(Wallet.create().address, WKA, FEE, 0, 'hola'));
    await post('/mine', { miner: ana.address });
    const proof = await (await fetch(base + '/proof/' + tx.id)).json();
    assert.ok(Block.verifyMerkleProof(tx.id, proof.branch, proof.header.merkleRoot));
    const headers = await (await fetch(base + '/headers?desde=1')).json();
    assert.strictEqual(headers.length, 2);
    const status = await (await fetch(base + '/tx/' + tx.id)).json();
    assert.strictEqual(status.confirmations, 1);
    assert.strictEqual(status.final, false);
    const info = await (await fetch(base + '/info')).json();
    assert.strictEqual(info.chainId, 'willka-regtest');
  } finally {
    await n.close();
  }
});

test('mainnet: era de lanzamiento, 43 bloques v1 y Era Andina (60 s, 5 WKA, halving ~3,8 años) hasta 21 M sin pasarse', () => {
  const { execFileSync } = require('child_process');
  const script = `const B=require(${JSON.stringify(path.join(__dirname, '..', 'src', 'blockchain.js'))}); const c=require(${JSON.stringify(path.join(__dirname, '..', 'src', 'config.js'))});
    let launch=0; for(let h=1;h<=c.LAUNCH_ERA_BLOCKS;h++) launch+=B.blockReward(h);
    let v1=0; for(let h=c.LAUNCH_ERA_BLOCKS+1;h<c.V2_HEIGHT;h++) v1+=B.blockReward(h);
    let total=launch+v1, r, h=c.V2_HEIGHT; while((r=B.blockReward(h))>0){ total+=Math.min(r*c.V2_HALVING_INTERVAL, c.MAX_SUPPLY-total); h+=c.V2_HALVING_INTERVAL; }
    console.log(JSON.stringify({g:B.blockReward(0), launch, v1, hours:c.LAUNCH_ERA_BLOCKS*c.TARGET_BLOCK_TIME_MS/3600000,
      last1:B.blockReward(c.V2_HEIGHT-1), first2:B.blockReward(c.V2_HEIGHT), half:B.blockReward(c.V2_HEIGHT+c.V2_HALVING_INTERVAL), total,
      bt1:c.blockTimeAt(c.V2_HEIGHT-1), bt2:c.blockTimeAt(c.V2_HEIGHT),
      years:c.V2_HALVING_INTERVAL*c.V2_BLOCK_TIME_MS/1000/31557600}));`;
  const out = JSON.parse(execFileSync(process.execPath, ['-e', script], { env: { ...process.env, WKA_NETWORK: 'main' } }).toString());
  assert.strictEqual(out.g, 0, 'el génesis no emite monedas');
  assert.strictEqual(out.launch, 1_100_000 * WKA);
  assert.strictEqual(out.v1, 43 * WKA, 'bloques 11.001–11.043 con reglas v1');
  assert.ok(out.hours > 30 && out.hours < 31, `la era de lanzamiento dura ${out.hours} h`);
  assert.strictEqual(out.last1, 1 * WKA);
  assert.strictEqual(out.first2, 5 * WKA);
  assert.strictEqual(out.half, 2.5 * WKA);
  assert.strictEqual(out.bt1, 10_000);
  assert.strictEqual(out.bt2, 60_000);
  assert.strictEqual(out.total, cfg.MAX_SUPPLY, `total ${out.total / WKA}`);
  assert.ok(out.years > 3.7 && out.years < 3.9, `cada era dura ${out.years} años`);
});

test('Era Andina (regtest, bloque 400): cambia la recompensa y la cadena sigue validando', () => {
  const bc = new Blockchain();
  const miner = Wallet.create().address;
  for (let i = 1; i < cfg.V2_HEIGHT + 3; i++) bc.mine(miner);
  assert.strictEqual(Blockchain.blockReward(cfg.V2_HEIGHT - 1), Math.floor(cfg.INITIAL_REWARD / 2 ** Math.floor((cfg.V2_HEIGHT - 2) / cfg.HALVING_INTERVAL)));
  assert.strictEqual(Blockchain.blockReward(cfg.V2_HEIGHT), cfg.V2_REWARD);
  assert.strictEqual(Blockchain.blockReward(cfg.V2_HEIGHT + cfg.V2_HALVING_INTERVAL), cfg.V2_REWARD / 2);
  assert.strictEqual(cfg.blockTimeAt(cfg.V2_HEIGHT), 60_000);
  const state = Blockchain.computeState(bc.chain); // revalida desde el génesis, cruzando el fork
  assert.strictEqual(state.supply, bc.state.supply);
});


test('sincronización por partes: un nodo nuevo descarga 1.200 bloques en tandas', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-sync-'));
  const quiet = () => {};
  const src = await startNode({ port: 39301, dataFile: path.join(dir, 'a.json'), log: quiet });
  try {
    const w = Wallet.create().address;
    for (let i = 0; i < 1200; i++) src.blockchain.mine(w);
    const fresh = await startNode({ port: 39302, peers: ['http://localhost:39301'], dataFile: path.join(dir, 'b.json'), log: quiet });
    try {
      assert.strictEqual(fresh.blockchain.height, 1200);
      assert.strictEqual(fresh.blockchain.latest.hash, src.blockchain.latest.hash);
      assert.strictEqual(Blockchain.load(path.join(dir, 'b.json')).height, 1200, 'quedó guardado en disco');
      const big = await fetch('http://localhost:39301/chain');
      assert.strictEqual(big.status, 200); // 1.201 bloques aún se permiten por /chain
    } finally {
      await fresh.close();
    }
  } finally {
    await src.close();
  }
});

test('sincronización por partes: resuelve una bifurcación corta con el peer', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-fork-'));
  const quiet = () => {};
  const a = await startNode({ port: 39303, dataFile: path.join(dir, 'a.json'), log: quiet });
  const b = await startNode({ port: 39304, dataFile: path.join(dir, 'b.json'), log: quiet });
  try {
    const w = Wallet.create().address;
    for (let i = 0; i < 5; i++) { a.blockchain.mine(w); }
    // b comparte los 5 primeros y luego sigue su propia rama más larga
    for (const blk of a.blockchain.chain.slice(1)) b.blockchain.addBlock(clone(blk));
    a.blockchain.mine(w);
    for (let i = 0; i < 4; i++) b.blockchain.mine(Wallet.create().address);
    await fetch('http://localhost:39303/peers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'http://localhost:39304' }) });
    assert.strictEqual(a.blockchain.latest.hash, b.blockchain.latest.hash);
    assert.strictEqual(a.blockchain.height, 9);
  } finally {
    await a.close();
    await b.close();
  }
});

test('Tocapus: #0 al bloque 1 y piezas de Oro a los mineros de la era de lanzamiento', () => {
  const bc = new Blockchain();
  const minero = Wallet.create().address;
  const otro = Wallet.create().address;
  bc.mine(minero); // bloque 1 → #0 Inti
  for (let h = 2; h <= 20; h++) bc.mine(h === 10 ? otro : minero);
  const owner = (id) => bc.state.tocapus.get(id)?.owner;
  assert.strictEqual(owner(0), minero);
  assert.strictEqual(owner(1), minero); // bloque 5
  assert.strictEqual(owner(2), otro); // bloque 10
  assert.strictEqual(owner(4), minero); // bloque 20
  assert.strictEqual(bc.state.tocapus.size, 1 + cfg.TOCAPU_MINER_PIECES);
  assert.strictEqual(bc.state.tocapus.get(0).seed, bc.chain[1].hash);
  assert.ok(Blockchain.isValidChain(clone(bc.chain)).valid);
});

test('Tocapus: los Guardianes se reclaman quemando WKA, uno por dirección y con tope', () => {
  // regtest: 5 Guardianes, máx. 2 reclamos por bloque, el precio sube cada 2 (1, 1, 2, 2, 3 WKA)
  const bc = new Blockchain();
  const rico = Wallet.create();
  const claimOf = (w, nonce, amount = cfg.tocapuBurnFor(bc.state.guardians)) => new Transaction({ type: 'claim', from: w.address, to: w.address, amount, fee: FEE, nonce }).signWith(w);
  for (let h = 1; h <= 18; h++) bc.mine(rico.address);
  assert.throws(() => bc.addTransaction(claimOf(rico, 0)), /se reclaman desde el bloque/);
  bc.mine(rico.address);
  bc.mine(rico.address); // altura 20: el próximo bloque (21) ya admite reclamos
  const people = Array.from({ length: 6 }, () => Wallet.create());
  people.forEach((p, i) => bc.addTransaction(rico.createTransaction(p.address, 10 * WKA, FEE, i)));
  bc.mine(rico.address);
  const supplyBefore = bc.state.supply;
  const burns = [];
  for (let i = 0; i < 5; i++) {
    const amount = cfg.tocapuBurnFor(i);
    burns.push(amount);
    bc.addTransaction(claimOf(people[i], 0, amount));
  }
  assert.deepStrictEqual(burns.map((b) => b / WKA), [1, 1, 2, 2, 3], 'precio por tramos');
  assert.throws(() => bc.addTransaction(claimOf(people[5], 0, cfg.tocapuBurnFor(5))), /todos los Tocapus Guardianes/, 'el sexto ya no alcanza');
  assert.throws(() => bc.addTransaction(claimOf(people[5], 0, WKA)), /todos los Tocapus Guardianes|precio actual/);
  // Tope por bloque: 5 reclamos necesitan 3 bloques
  bc.mine(rico.address);
  assert.strictEqual(bc.state.guardians, 2);
  bc.mine(rico.address);
  assert.strictEqual(bc.state.guardians, 4);
  bc.mine(rico.address);
  assert.strictEqual(bc.state.guardians, 5);
  const firstGuardian = 1 + cfg.TOCAPU_MINER_PIECES;
  people.slice(0, 5).forEach((p, i) => assert.strictEqual(bc.state.tocapus.get(firstGuardian + i).owner, p.address));
  const totalBurn = burns.reduce((a, b) => a + b, 0);
  const rewards = [1, 2, 3].reduce((acc, k) => acc + Blockchain.blockReward(bc.height - 3 + k), 0);
  assert.strictEqual(bc.state.supply, supplyBefore + rewards - totalBurn, 'la quema sale de circulación');
  assert.throws(() => Blockchain.applyTransfer(Blockchain.cloneState(bc.state), claimOf(people[0], 1, WKA), bc.chain.length), /ya reclamó|todos los Tocapus/);
  assert.ok(Blockchain.isValidChain(clone(bc.chain)).valid);
});

test('auditoría: un reclamo con el precio equivocado se rechaza', () => {
  const bc = new Blockchain();
  const w = Wallet.create();
  for (let h = 1; h <= 20; h++) bc.mine(w.address);
  const cheap = new Transaction({ type: 'claim', from: w.address, to: w.address, amount: 2 * WKA, fee: FEE, nonce: 0 }).signWith(w);
  assert.throws(() => bc.addTransaction(cheap), /precio actual de un Guardián es 1 WKA/);
  const weird = new Transaction({ type: 'claim', from: w.address, to: w.address, amount: WKA / 2, fee: FEE, nonce: 0 }).signWith(w);
  assert.throws(() => weird.validateStructure(), /Monto de quema inválido/);
});

test('auditoría: el arte de un Guardián se revela con un bloque FUTURO (nadie puede elegir rareza)', () => {
  const bc = new Blockchain();
  const w = Wallet.create();
  for (let h = 1; h <= 20; h++) bc.mine(w.address);
  const claim = new Transaction({ type: 'claim', from: w.address, to: w.address, amount: cfg.tocapuBurnFor(0), fee: FEE, nonce: 0 }).signWith(w);
  bc.addTransaction(claim);
  bc.mine(w.address); // bloque 21: el reclamo entra
  const id = 1 + cfg.TOCAPU_MINER_PIECES;
  const piece = bc.state.tocapus.get(id);
  assert.strictEqual(piece.seed, null, 'aún sin revelar');
  assert.strictEqual(piece.revealAt, 21 + cfg.TOCAPU_REVEAL_DELAY);
  for (let i = 0; i < cfg.TOCAPU_REVEAL_DELAY; i++) bc.mine(w.address);
  const revealed = bc.state.tocapus.get(id);
  const { sha256 } = require('../src/crypto');
  assert.strictEqual(revealed.seed, sha256(bc.chain[21 + cfg.TOCAPU_REVEAL_DELAY].hash + claim.id));
  assert.strictEqual(revealed.revealAt, undefined);
  // Tras recargar desde cero (validación completa) el resultado es idéntico
  assert.strictEqual(Blockchain.computeState(bc.chain).tocapus.get(id).seed, revealed.seed);
});

test('auditoría: un bloque con más reclamos que el tope es inválido', () => {
  const bc = new Blockchain();
  const rico = Wallet.create();
  for (let h = 1; h <= 20; h++) bc.mine(rico.address);
  const people = Array.from({ length: 3 }, () => Wallet.create());
  people.forEach((p, i) => bc.addTransaction(rico.createTransaction(p.address, 10 * WKA, FEE, i)));
  bc.mine(rico.address);
  const claims = people.map((p, i) => new Transaction({ type: 'claim', from: p.address, to: p.address, amount: cfg.tocapuBurnFor(i), fee: FEE, nonce: 0 }).signWith(p));
  const index = bc.chain.length;
  const forged = new Block({
    index, timestamp: Date.now(), previousHash: bc.latest.hash, target: Blockchain.expectedTarget(bc.chain, index),
    transactions: [Transaction.coinbase(rico.address, Blockchain.blockReward(index) + 3 * FEE, index), ...claims],
  }).mine();
  assert.throws(() => bc.addBlock(forged), /demasiados reclamos/);
});

test('auditoría: se puede gastar un pago recibido que aún no se confirma', () => {
  const bc = new Blockchain();
  const ana = Wallet.create();
  const beto = Wallet.create();
  const carla = Wallet.create();
  bc.mine(ana.address);
  bc.addTransaction(ana.createTransaction(beto.address, 10 * WKA, FEE, 0));
  bc.addTransaction(beto.createTransaction(carla.address, 4 * WKA, FEE, 0)); // beto aún no tiene saldo confirmado
  bc.mine(ana.address);
  assert.strictEqual(bc.getBalance(carla.address), 4 * WKA);
});

test('Tocapus: solo el dueño puede transferirlos y la cadena lo valida', () => {
  const bc = new Blockchain();
  const dueno = Wallet.create();
  const amigo = Wallet.create();
  const ladron = Wallet.create();
  bc.mine(dueno.address); // #0
  bc.mine(ladron.address);
  const steal = new Transaction({ type: 'nft', from: ladron.address, to: amigo.address, amount: 0, fee: FEE, nonce: 0, asset: 0 }).signWith(ladron);
  assert.throws(() => bc.addTransaction(steal), /no te pertenece/);
  const ghost = new Transaction({ type: 'nft', from: dueno.address, to: amigo.address, amount: 0, fee: FEE, nonce: 0, asset: 3 }).signWith(dueno);
  assert.throws(() => bc.addTransaction(ghost), /todavía no existe/);
  bc.addTransaction(new Transaction({ type: 'nft', from: dueno.address, to: amigo.address, amount: 0, fee: FEE, nonce: 0, asset: 0, memo: 'Para ti' }).signWith(dueno));
  bc.mine(dueno.address);
  assert.strictEqual(bc.state.tocapus.get(0).owner, amigo.address);
  const tampered = clone(bc.chain);
  tampered[3].transactions[1].to = ladron.address;
  assert.ok(!Blockchain.isValidChain(tampered).valid);
  assert.throws(() => new Transaction({ type: 'nft', from: dueno.address, to: amigo.address, amount: 5, fee: FEE, nonce: 1, asset: 0 }).signWith(dueno).validateStructure(), /monto 0/);
  assert.throws(() => new Transaction({ type: 'claim', from: dueno.address, to: amigo.address, amount: cfg.TOCAPU_CLAIM_BURN, fee: FEE, nonce: 1 }).signWith(dueno).validateStructure(), /tu propia dirección/);
  assert.throws(() => new Transaction({ type: 'transfer', from: dueno.address, to: amigo.address, amount: WKA, fee: FEE, nonce: 1, asset: 2 }).signWith(dueno).validateStructure(), /número de pieza/);
});

test('Tocapus: API del nodo con la colección y las piezas de cada dirección', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-toc-'));
  const n = await startNode({ port: 39305, dataFile: path.join(dir, 't.json'), log: () => {} });
  try {
    const w = Wallet.create().address;
    for (let i = 0; i < 5; i++) n.blockchain.mine(w);
    const all = await (await fetch('http://localhost:39305/tocapus')).json();
    assert.strictEqual(all.total, cfg.TOCAPU_TOTAL);
    assert.deepStrictEqual(all.items.map((t) => t.id), [0, 1]);
    const one = await (await fetch('http://localhost:39305/tocapu/0')).json();
    assert.strictEqual(one.kind, 'inti');
    assert.strictEqual(one.owner, w);
    const addr = await (await fetch('http://localhost:39305/address/' + w)).json();
    assert.strictEqual(addr.tocapus.length, 2);
    assert.strictEqual(addr.claimedTocapu, false);
    assert.strictEqual((await fetch('http://localhost:39305/tocapu/99')).status, 404);
    const art = await fetch('http://localhost:39305/tocapu-art.js');
    assert.match(await art.text(), /export function tocapuSVG/);
  } finally {
    await n.close();
  }
});
