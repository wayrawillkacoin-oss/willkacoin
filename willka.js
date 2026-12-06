#!/usr/bin/env node
// CLI de WillkaCoin. Ejecuta `node willka.js ayuda` para ver los comandos.
// La red se elige ANTES de cargar la configuración: --red main|test|regtest (o WKA_NETWORK).
const redIdx = process.argv.indexOf('--red');
if (redIdx > 0 && process.argv[redIdx + 1]) {
  process.env.WKA_NETWORK = process.argv[redIdx + 1];
  process.argv.splice(redIdx, 2);
}
const path = require('path');
const readline = require('readline');
const cfg = require('./src/config');
const Blockchain = require('./src/blockchain');
const Wallet = require('./src/wallet');
const { isValidAddress } = require('./src/crypto');
const { toUnits, formatUnits } = require('./src/units');
const { difficultyOf } = require('./src/pow');
const { startNode } = require('./src/node');
const Transaction = require('./src/transaction');

const ROOT = __dirname;
const WALLETS_DIR = path.join(ROOT, 'wallets');
const DATA_DIR = process.env.WKA_DATA_DIR || path.join(ROOT, 'data', cfg.NETWORK);
const DATA_FILE = path.join(DATA_DIR, 'chain.json');

// ---------- utilidades ----------

function parseArgs(argv) {
  const args = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const key = argv[i].slice(2);
      const next = argv[i + 1];
      opts[key] = next && !next.startsWith('--') ? (i++, next) : true;
    } else args.push(argv[i]);
  }
  return { args, opts };
}

function resolveAddress(nameOrAddress) {
  if (!nameOrAddress) throw new Error('Falta la wallet o dirección');
  if (isValidAddress(nameOrAddress)) return nameOrAddress;
  if (nameOrAddress.startsWith(cfg.ADDRESS_PREFIX)) throw new Error('Dirección WKA inválida (revisa que esté completa: tiene checksum)');
  return Wallet.readAddress(WALLETS_DIR, nameOrAddress);
}

// Pide la contraseña sin mostrarla en pantalla. Para scripts se puede usar la variable WKA_PASSWORD.
function askPassword(prompt) {
  if (process.env.WKA_PASSWORD) return Promise.resolve(process.env.WKA_PASSWORD);
  if (!process.stdin.isTTY) return Promise.reject(new Error('Sin terminal interactiva: define la variable WKA_PASSWORD'));
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => rl.output.write(s.includes(prompt) || s === '\r\n' || s === '\n' ? s : '*'.repeat(s.length));
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function askNewPassword() {
  if (process.env.WKA_PASSWORD) return process.env.WKA_PASSWORD;
  const p1 = await askPassword('Nueva contraseña (mínimo 8 caracteres): ');
  Wallet.checkPassword(p1);
  const p2 = await askPassword('Repite la contraseña: ');
  if (p1 !== p2) throw new Error('Las contraseñas no coinciden');
  return p1;
}

async function unlockWallet(name) {
  if (!Wallet.isEncrypted(WALLETS_DIR, name)) {
    console.log(`⚠️  La wallet "${name}" NO está cifrada. Protégela con: node willka.js wallet cifrar ${name}`);
    return Wallet.load(WALLETS_DIR, name);
  }
  return Wallet.load(WALLETS_DIR, name, await askPassword(`Contraseña de "${name}": `));
}

async function api(nodeUrl, route, body) {
  const headers = { 'content-type': 'application/json' };
  if (process.env.WKA_MINE_TOKEN) headers['x-wka-token'] = process.env.WKA_MINE_TOKEN;
  const res = await fetch(nodeUrl.replace(/\/$/, '') + route, body ? { method: 'POST', headers, body: JSON.stringify(body) } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

const short = (h) => (h ? h.slice(0, 16) + '…' : '-');
const loadChain = () => Blockchain.load(DATA_FILE);

// ---------- comandos ----------

const commands = {
  async wallet({ args }) {
    const [sub, name] = args;
    if (sub === 'crear') {
      if (!name) throw new Error('Uso: wallet crear <nombre>');
      Wallet.fileFor(WALLETS_DIR, name); // valida el nombre antes de pedir la contraseña
      const password = await askNewPassword();
      const w = Wallet.create();
      const file = w.save(WALLETS_DIR, name, password);
      console.log(`✅ Wallet "${name}" creada y cifrada`);
      console.log(`   Dirección: ${w.address}`);
      console.log(`   Archivo:   ${file}`);
      console.log('   ⚠️  Haz copia de seguridad del archivo y recuerda la contraseña: si pierdes cualquiera de los dos, pierdes tus WKA.');
    } else if (sub === 'cifrar') {
      if (!name) throw new Error('Uso: wallet cifrar <nombre>');
      if (Wallet.isEncrypted(WALLETS_DIR, name)) return console.log(`La wallet "${name}" ya está cifrada.`);
      const w = Wallet.load(WALLETS_DIR, name);
      const password = await askNewPassword();
      w.save(WALLETS_DIR, name, password, { overwrite: true });
      console.log(`🔒 Wallet "${name}" cifrada. Dirección sin cambios: ${w.address}`);
      console.log('   Borra cualquier copia antigua sin cifrar que hayas hecho de este archivo.');
    } else if (sub === 'exportar') {
      if (!name) throw new Error('Uso: wallet exportar <nombre>');
      const w = await unlockWallet(name);
      console.log('⚠️  CLAVE PRIVADA: quien tenga este texto controla TODOS tus WKA. No la compartas, no le tomes captura.');
      console.log('   Úsala solo para importar tu wallet en willkacoin.com/wallet o en otra computadora tuya.\n');
      console.log(`   ${w.exportRawPrivateKey()}\n`);
    } else if (sub === 'importar') {
      const raw = args[2];
      if (!name || !raw) throw new Error('Uso: wallet importar <nombre> <clave-privada-hex>');
      const w = Wallet.fromRawPrivateKey(raw);
      Wallet.fileFor(WALLETS_DIR, name);
      const password = await askNewPassword();
      w.save(WALLETS_DIR, name, password);
      console.log(`✅ Wallet "${name}" importada y cifrada\n   Dirección: ${w.address}`);
    } else if (sub === 'lista') {
      const list = Wallet.list(WALLETS_DIR);
      if (!list.length) return console.log('No hay wallets. Crea una con: node willka.js wallet crear <nombre>');
      const bc = loadChain();
      for (const w of list) console.log(`${w.encrypted ? '🔒' : '⚠️ '} ${w.name.padEnd(16)} ${w.address}  ${formatUnits(bc.getBalance(w.address))}`);
    } else if (sub === 'ver') {
      if (!name) throw new Error('Uso: wallet ver <nombre>');
      const encrypted = Wallet.isEncrypted(WALLETS_DIR, name);
      console.log(`Nombre:    ${name}\nDirección: ${Wallet.readAddress(WALLETS_DIR, name)}\nCifrada:   ${encrypted ? 'sí 🔒' : 'NO ⚠️  (usa: wallet cifrar ' + name + ')'}`);
    } else {
      throw new Error('Uso: wallet crear|cifrar|ver|exportar <nombre> | wallet importar <nombre> <clave> | wallet lista');
    }
  },

  async saldo({ args, opts }) {
    const address = resolveAddress(args[0]);
    if (opts.nodo) {
      const b = await api(opts.nodo, `/balance/${address}`);
      console.log(`${address}\nSaldo: ${formatUnits(b.balance)} (disponible: ${formatUnits(b.available)})`);
    } else {
      const bc = loadChain();
      console.log(`${address}\nSaldo: ${formatUnits(bc.getBalance(address))} (disponible: ${formatUnits(bc.availableBalance(address))})`);
    }
  },

  async enviar({ args, opts }) {
    const [fromName, to, amountStr] = args;
    if (!fromName || !to || !amountStr) throw new Error('Uso: enviar <wallet-origen> <wallet|dirección-destino> <cantidad> [--fee 0.001] [--nota "texto"] [--nodo URL]');
    const memo = typeof opts.nota === 'string' ? opts.nota : '';
    const toAddress = resolveAddress(to);
    const amount = toUnits(amountStr);
    const fee = toUnits(opts.fee ?? '0.0001');
    const wallet = await unlockWallet(fromName);

    if (opts.nodo) {
      const { nextNonce } = await api(opts.nodo, `/balance/${wallet.address}`);
      const tx = wallet.createTransaction(toAddress, amount, fee, nextNonce, memo);
      await api(opts.nodo, '/transactions', tx);
      console.log(`📨 Transacción enviada al nodo ${opts.nodo}\n   ID: ${tx.id}`);
    } else {
      const bc = loadChain();
      const tx = wallet.createTransaction(toAddress, amount, fee, bc.nextNonce(wallet.address), memo);
      bc.addTransaction(tx);
      bc.save(DATA_FILE);
      console.log(`📨 ${formatUnits(amount)} → ${toAddress} (comisión ${formatUnits(fee)})\n   ID: ${tx.id}`);
    }
    console.log('   Quedará confirmada cuando se mine el siguiente bloque.');
  },

  async minar({ args, opts }) {
    const miner = resolveAddress(args[0]);
    const count = Number(opts.bloques || 1);
    if (!Number.isInteger(count) || count < 1) throw new Error('--bloques debe ser un entero positivo');
    const bc = opts.nodo ? null : loadChain();
    for (let i = 0; i < count; i++) {
      const t0 = Date.now();
      const block = opts.nodo ? await api(opts.nodo, '/mine', { miner }) : await bc.mineAsync(miner);
      if (bc) bc.save(DATA_FILE);
      const reward = block.transactions[0]?.type === 'coinbase' ? block.transactions[0].amount : 0;
      console.log(`⛏️  Bloque #${block.index} | ${block.transactions.length} tx | dificultad ${difficultyOf(block.target).toFixed(2)} | nonce ${block.nonce} | ${Date.now() - t0} ms | +${formatUnits(reward)}\n   hash ${block.hash}`);
    }
  },

  async cadena() {
    const bc = loadChain();
    for (const b of bc.chain) {
      console.log(`#${String(b.index).padEnd(5)} ${short(b.hash)} prev ${short(b.previousHash)} dif ${difficultyOf(b.target).toFixed(2)} tx ${b.transactions.length}  ${new Date(b.timestamp).toLocaleString()}`);
    }
  },

  async bloque({ args }) {
    const bc = loadChain();
    const b = bc.chain[Number(args[0])];
    if (!b) throw new Error('Bloque no encontrado');
    console.log(JSON.stringify(b, null, 2));
  },

  async pendientes() {
    const bc = loadChain();
    if (!bc.mempool.length) return console.log('No hay transacciones pendientes.');
    for (const tx of bc.mempool) console.log(`${short(tx.id)} ${short(tx.from)} → ${short(tx.to)} ${formatUnits(tx.amount)} (fee ${formatUnits(tx.fee)})`);
  },

  async tx({ args, opts }) {
    const id = args[0];
    if (!/^[0-9a-f]{64}$/.test(id || '')) throw new Error('Uso: tx <id de 64 caracteres> [--nodo URL]');
    let found;
    if (opts.nodo) found = await api(opts.nodo, `/tx/${id}`);
    else {
      const bc = loadChain();
      found = bc.findTransaction(id);
      if (!found) throw new Error('Transacción no encontrada');
      found = { ...found, confirmations: bc.confirmations(found.block), final: bc.isFinal(found.block) };
    }
    const t = found.tx;
    const estado = found.block == null ? '⏳ pendiente' : found.final ? '✅ FINAL (irreversible)' : `🟡 confirmada (${found.confirmations} de ${cfg.FINALITY_CONFIRMATIONS} para ser final)`;
    console.log(`${estado}
   ${t.from || 'recompensa'} → ${t.to}
   Monto: ${formatUnits(t.amount)}  Comisión: ${formatUnits(t.fee)}${t.memo ? `
   Nota:  ${t.memo}` : ''}
   Bloque: ${found.block ?? '-'}`);
  },

  // Tocapus Génesis: coleccionables nativos de edición limitada
  async tocapu({ args, opts }) {
    const [sub, who, a2, a3] = args;
    const fee = toUnits(opts.fee ?? '0.0001');
    const send = async (wallet, build) => {
      if (opts.nodo) {
        const { nextNonce } = await api(opts.nodo, `/balance/${wallet.address}`);
        const tx = build(nextNonce).signWith(wallet);
        await api(opts.nodo, '/transactions', tx);
        return tx;
      }
      const bc = loadChain();
      const tx = build(bc.nextNonce(wallet.address)).signWith(wallet);
      bc.addTransaction(tx);
      bc.save(DATA_FILE);
      return tx;
    };
    if (sub === 'lista') {
      const address = resolveAddress(who);
      const list = opts.nodo ? (await api(opts.nodo, `/address/${address}`)).tocapus : [...loadChain().state.tocapus].filter(([, t]) => t.owner === address).map(([id, t]) => ({ id, ...t, kind: Blockchain.tocapuKind(id) }));
      if (!list.length) return console.log('Esta dirección no tiene Tocapus todavía.');
      for (const t of list) console.log(`🪢 Tocapu #${t.id} · ${t.kind === 'inti' ? 'Inti (pieza única)' : t.kind === 'oro' ? 'Oro' : 'Guardián'}  — obtenido en el bloque ${t.block}`);
      console.log(`
   Total: ${list.length} de ${cfg.TOCAPU_TOTAL}. Míralos con su arte en willkacoin.com/wallet`);
    } else if (sub === 'reclamar') {
      if (!who) throw new Error('Uso: tocapu reclamar <wallet> [--nodo URL]');
      const wallet = await unlockWallet(who);
      // Precio actual (sube por tramos y cuenta los reclamos que ya están en cola)
      const burn = opts.nodo
        ? (await api(opts.nodo, '/info')).tocapus.claimBurn
        : (() => { const bc = loadChain(); return cfg.tocapuBurnFor(bc.state.guardians + bc.mempool.filter((t) => t.type === 'claim').length); })();
      const tx = await send(wallet, (nonce) => new Transaction({ type: 'claim', from: wallet.address, to: wallet.address, amount: burn, fee, nonce }));
      console.log(`🪢 Reclamo enviado: quemas ${formatUnits(burn)}. Tu Tocapu Guardián aparecerá al confirmarse y su arte se revelará ${cfg.TOCAPU_REVEAL_DELAY} bloques después.
   ID: ${tx.id}`);
    } else if (sub === 'enviar') {
      const id = Number(a2);
      if (!who || !Number.isInteger(id) || !a3) throw new Error('Uso: tocapu enviar <wallet> <número> <destino> [--nodo URL]');
      const to = resolveAddress(a3);
      const wallet = await unlockWallet(who);
      const tx = await send(wallet, (nonce) => new Transaction({ type: 'nft', from: wallet.address, to, amount: 0, fee, nonce, asset: id }));
      console.log(`🪢 Tocapu #${id} enviado a ${to}
   ID: ${tx.id}`);
    } else {
      throw new Error('Uso: tocapu lista <wallet|dirección> | tocapu reclamar <wallet> | tocapu enviar <wallet> <número> <destino>');
    }
  },

  async validar() {
    const bc = loadChain(); // load() ya revalida todo desde el génesis
    console.log(`✅ Cadena válida: ${bc.chain.length} bloques verificados (firmas, saldos, prueba de trabajo y enlaces).`);
  },

  async info({ opts }) {
    const i = opts.nodo ? await api(opts.nodo, '/info') : loadChain().info();
    console.log(`🪙 ${i.name} (${i.ticker}) — red ${i.network || cfg.NETWORK}
   Altura:              ${i.height}
   Último hash:         ${i.latestHash}
   Monedas emitidas:    ${formatUnits(i.supply)} de ${formatUnits(i.maxSupply)}
   Recompensa próxima:  ${formatUnits(i.nextReward)}
   Dificultad próxima:  ${Number(i.nextDifficulty).toFixed(2)}
   Tx pendientes:       ${i.mempool}`);
  },

  async nodo({ opts }) {
    const port = Number(opts.puerto || process.env.WKA_PORT || cfg.DEFAULT_PORT);
    const host = opts.host || process.env.WKA_HOST || '127.0.0.1';
    const publicUrl = opts.url || process.env.WKA_URL;
    const mineToken = (typeof opts['token-minar'] === 'string' && opts['token-minar']) || process.env.WKA_MINE_TOKEN || null;
    const peerStr = typeof opts.peers === 'string' ? opts.peers : process.env.WKA_PEERS || '';
    const peers = peerStr.split(',').map((p) => p.trim().replace(/\/$/, '')).filter(Boolean);
    const autoMineArg = typeof opts.minar === 'string' ? opts.minar : process.env.WKA_AUTOMINE;
    const autoMine = autoMineArg ? resolveAddress(autoMineArg) : null;
    await startNode({ port, host, publicUrl, peers, mineToken, autoMine, dataFile: path.join(DATA_DIR, `node-${port}.json`) });
  },

  async ayuda() {
    console.log(`🪙 ${cfg.NAME} (${cfg.TICKER}) — comandos

  node willka.js wallet crear <nombre>             Crea una wallet nueva (cifrada con contraseña)
  node willka.js wallet cifrar <nombre>            Cifra una wallet antigua sin contraseña
  node willka.js wallet lista                      Lista tus wallets y saldos
  node willka.js wallet ver <nombre>               Muestra dirección y si está cifrada
  node willka.js wallet exportar <nombre>          Muestra la clave privada (para la wallet web)
  node willka.js wallet importar <nombre> <clave>  Importa una clave privada
  node willka.js saldo <wallet|dirección>          Consulta un saldo
  node willka.js enviar <origen> <destino> <cant>  Envía WKA   [--fee 0.0001] [--nota "Factura 12"]
  node willka.js tx <id>                           Estado de un pago (confirmaciones / final)
  node willka.js tocapu lista <wallet>             Tus Tocapus Génesis (coleccionables)
  node willka.js tocapu reclamar <wallet>          Reclama un Tocapu Guardián (quema de 1 a 4 WKA)
  node willka.js tocapu enviar <wallet> <n> <dir>  Regala o vende un Tocapu
  node willka.js minar <wallet|dirección>          Mina un bloque [--bloques N]
  node willka.js cadena                            Lista los bloques
  node willka.js bloque <n>                        Muestra un bloque completo
  node willka.js pendientes                        Transacciones sin confirmar
  node willka.js validar                           Revalida toda la cadena
  node willka.js info                              Estado de la red
  node willka.js nodo [--puerto 3001] [--peers http://localhost:3002,...] [--minar <wallet>]
                                                 Inicia un nodo de red + explorador web
                                                 (--minar: mina sin parar en todos los núcleos)
       Nodo público (VPS): --host 0.0.0.0 --url http://TU_IP:3001 [--token-minar CLAVE]

  Añade --nodo http://localhost:3001 a saldo, enviar, minar, tx o info para usar un nodo de red.
  Añade --red test o --red regtest para usar la red de pruebas o la red local (por defecto: main).`);
  },
};

(async () => {
  const [cmd = 'ayuda', ...rest] = process.argv.slice(2);
  const handler = commands[cmd];
  if (!handler) {
    console.error(`Comando desconocido: ${cmd}\n`);
    await commands.ayuda();
    process.exit(1);
  }
  try {
    await handler(parseArgs(rest));
  } catch (e) {
    console.error(`❌ ${e.message}`);
    process.exit(1);
  }
})();
