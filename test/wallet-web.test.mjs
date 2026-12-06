// Prueba que la wallet web (site/wallet/wka-core.js) es 100 % compatible con los nodos:
// mismas direcciones, mismas firmas y transacciones aceptadas por la red.
process.env.WKA_NETWORK = 'regtest';
import test from 'node:test';
import assert from 'node:assert';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as core from '../site/wallet/wka-core.js';

const require = createRequire(import.meta.url);
const crypto = require('crypto');
const { addressFromPublicKey, isValidAddress, verify } = require('../src/crypto');
const Transaction = require('../src/transaction');
const Wallet = require('../src/wallet');
const cfg = require('../src/config');
const { startNode } = require('../src/node');

test('wallet web: claves y direcciones idénticas a las del software oficial', async () => {
  for (let i = 0; i < 50; i++) {
    const priv = core.newPrivateKey();
    const spki = core.publicKeySpkiHex(priv);
    // Node reconstruye la misma clave pública desde el SPKI generado en el navegador
    const nodeKey = crypto.createPublicKey({ key: Buffer.from(spki, 'hex'), format: 'der', type: 'spki' });
    assert.strictEqual(nodeKey.asymmetricKeyDetails.namedCurve, 'secp256k1');
    const addr = await core.addressFromSpkiHex(spki);
    assert.strictEqual(addr, addressFromPublicKey(spki));
    assert.ok(isValidAddress(addr));
    assert.ok(await core.isValidAddress(addr));
  }
  const official = Wallet.create().address;
  assert.ok(await core.isValidAddress(official));
  assert.ok(!(await core.isValidAddress(official.slice(0, -1) + (official.endsWith('a') ? 'b' : 'a'))));
});

test('wallet web: 200 firmas aleatorias verificadas por OpenSSL (nodos)', async () => {
  const to = Wallet.create().address;
  for (let i = 0; i < 200; i++) {
    const priv = core.newPrivateKey();
    const publicKey = core.publicKeySpkiHex(priv);
    const from = await core.addressFromSpkiHex(publicKey);
    const tx = await core.signTransaction({ priv, from, publicKey, to, amount: 1 + i, fee: core.MIN_FEE, nonce: i, memo: i % 2 ? 'Factura ñandú 🙌' : '', chainId: cfg.CHAIN_ID });
    assert.ok(verify(core.txPayload(tx, cfg.CHAIN_ID), tx.signature, publicKey));
    assert.doesNotThrow(() => Transaction.from(tx).validateStructure());
  }
});

test('wallet web: una firma para otra red es rechazada (anti-replay)', async () => {
  const priv = core.newPrivateKey();
  const publicKey = core.publicKeySpkiHex(priv);
  const from = await core.addressFromSpkiHex(publicKey);
  const tx = await core.signTransaction({ priv, from, publicKey, to: Wallet.create().address, amount: 5, fee: core.MIN_FEE, nonce: 0, chainId: 'willka-main-1' });
  assert.throws(() => Transaction.from(tx).validateStructure(), /Firma inválida/);
});

test('wallet web: bóveda cifrada, montos y QR de cobro', async () => {
  const priv = core.newPrivateKey();
  const vault = await core.encryptVault(priv, 'contraseña-segura');
  assert.ok(!JSON.stringify(vault).includes(core.toHex(priv)));
  assert.deepStrictEqual(await core.decryptVault(vault, 'contraseña-segura'), priv);
  await assert.rejects(core.decryptVault(vault, 'otra-contraseña'), /incorrecta/);
  await assert.rejects(core.encryptVault(priv, 'corta'), /8 caracteres/);
  assert.strictEqual(core.toUnits('0,5'), 50_000_000);
  assert.strictEqual(core.toUnits('1.00000001'), 100_000_001);
  assert.throws(() => core.toUnits('1.123456789'));
  const addr = Wallet.create().address;
  const uri = core.paymentUri(addr, '2.5', 'Café en Huaraz');
  assert.deepStrictEqual(core.parsePaymentUri(uri), { address: addr, amount: '2.5', memo: 'Café en Huaraz' });
  assert.deepStrictEqual(core.parsePaymentUri(addr), { address: addr, amount: '', memo: '' });
  assert.strictEqual(core.parsePaymentUri('hola'), null);
});

test('wallet web: importa una clave exportada por la CLI y viceversa', async () => {
  const w = Wallet.create();
  const raw = w.exportRawPrivateKey();
  const priv = core.parsePrivateKey(raw);
  assert.strictEqual(await core.addressFromSpkiHex(core.publicKeySpkiHex(priv)), w.address);
  const back = Wallet.fromRawPrivateKey(core.toHex(priv));
  assert.strictEqual(back.address, w.address);
});

test('wallet web: pago completo contra un nodo real (minar → enviar → confirmar)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-web-'));
  const node = await startNode({ port: 39201, dataFile: path.join(dir, 'n.json'), log: () => {} });
  const base = 'http://localhost:39201';
  const post = (route, body) => fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const priv = core.newPrivateKey();
    const publicKey = core.publicKeySpkiHex(priv);
    const me = await core.addressFromSpkiHex(publicKey);
    await post('/mine', { miner: me });
    const info = await (await fetch(base + '/info')).json();
    const { nextNonce } = await (await fetch(base + '/balance/' + me)).json();
    const friend = Wallet.create().address;
    const tx = await core.signTransaction({ priv, from: me, publicKey, to: friend, amount: core.toUnits('12.5'), fee: core.MIN_FEE, nonce: nextNonce, memo: 'Desde la wallet web', chainId: info.chainId });
    const sent = await post('/transactions', tx);
    assert.strictEqual(sent.status, 200, JSON.stringify(sent.body));
    await post('/mine', { miner: me });
    const friendInfo = await (await fetch(base + '/address/' + friend)).json();
    assert.strictEqual(friendInfo.balance, core.toUnits('12.5'));
    assert.strictEqual(friendInfo.transactions[0].memo, 'Desde la wallet web');
  } finally {
    await node.close();
  }
});

test('arte de Tocapus: determinista, con rarezas en las proporciones previstas', async () => {
  const art = await import('../site/wallet/tocapu-art.js');
  const seed = 'a'.repeat(64);
  assert.strictEqual(art.tocapuSVG(500, seed), art.tocapuSVG(500, seed));
  assert.notStrictEqual(art.tocapuSVG(500, seed), art.tocapuSVG(500, 'b'.repeat(64)));
  assert.strictEqual(art.tocapuTraits(0, seed).tier, 'Única');
  assert.strictEqual(art.tocapuTraits(50, seed).tier, 'Oro');
  const tally = {};
  for (let i = 0; i < 20000; i++) {
    const s = crypto.createHash('sha256').update('t' + i).digest('hex');
    const t = art.tocapuTraits(200, s).tier;
    tally[t] = (tally[t] || 0) + 1;
  }
  const pct = (k) => (100 * (tally[k] || 0)) / 20000;
  assert.ok(Math.abs(pct('Legendario') - 1.2) < 0.4, `Legendario ${pct('Legendario')}%`);
  assert.ok(Math.abs(pct('Épico') - 4.7) < 0.8, `Épico ${pct('Épico')}%`);
  assert.ok(Math.abs(pct('Raro') - 17.6) < 1.5, `Raro ${pct('Raro')}%`);
  assert.match(art.tocapuSVG(0, seed), /^<svg[^>]+viewBox="0 0 100 100"/);
});

test('wallet web: reclamar y transferir Tocapus con firmas que acepta el nodo', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wka-wt-'));
  const node = await startNode({ port: 39202, dataFile: path.join(dir, 'n.json'), log: () => {} });
  const base = 'http://localhost:39202';
  const post = (route, body) => fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const priv = core.newPrivateKey();
    const publicKey = core.publicKeySpkiHex(priv);
    const me = await core.addressFromSpkiHex(publicKey);
    for (let i = 0; i < cfg.TOCAPU_CLAIM_OPEN; i++) node.blockchain.mine(me);
    const info = await (await fetch(base + '/info')).json();
    let { nextNonce } = await (await fetch(base + '/balance/' + me)).json();
    const claim = await core.signTocapuClaim({ priv, from: me, publicKey, fee: core.MIN_FEE, nonce: nextNonce, burn: info.tocapus.claimBurn, chainId: info.chainId });
    const r1 = await post('/transactions', claim);
    assert.strictEqual(r1.status, 200, JSON.stringify(r1.body));
    node.blockchain.mine(me);
    const friend = Wallet.create().address;
    nextNonce = (await (await fetch(base + '/balance/' + me)).json()).nextNonce;
    const give = await core.signTocapuTransfer({ priv, from: me, publicKey, to: friend, id: 0, fee: core.MIN_FEE, nonce: nextNonce, chainId: info.chainId });
    const r2 = await post('/transactions', give);
    assert.strictEqual(r2.status, 200, JSON.stringify(r2.body));
    node.blockchain.mine(me);
    const mine = await (await fetch(base + '/address/' + me)).json();
    assert.ok(mine.claimedTocapu);
    assert.ok(mine.tocapus.some((t) => t.kind === 'guardian'));
    assert.ok(!mine.tocapus.some((t) => t.id === 0));
    const theirs = await (await fetch(base + '/address/' + friend)).json();
    assert.deepStrictEqual(theirs.tocapus.map((t) => t.id), [0]);
  } finally {
    await node.close();
  }
});

test('auditoría: el arte no permite inyectar HTML aunque el nodo envíe datos maliciosos', async () => {
  const art = await import('../site/wallet/tocapu-art.js');
  const evil = '"><script>alert(1)</script><x a="';
  for (const svg of [art.tocapuSVG(evil, evil, { size: evil, minerPieces: evil }), art.mysterySVG(evil, { size: evil })]) {
    assert.ok(!/<script|onerror|onload/i.test(svg), 'sin código inyectado');
    assert.match(svg, /^<svg /);
  }
  assert.strictEqual(art.tocapuTraits(evil, 'zz').id, 0);
});
