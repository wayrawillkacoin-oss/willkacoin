// Núcleo de la wallet web de WillkaCoin (se ejecuta en el navegador; también funciona en Node 20+).
// - Claves secp256k1 con @noble/secp256k1 (librería auditada, alojada en este mismo sitio).
// - Mismo formato que el software oficial: clave pública SPKI-DER, direcciones WKA con checksum,
//   firmas ECDSA-SHA256 en DER y el mismo mensaje firmado (con CHAIN_ID anti-replay).
// - La clave privada se guarda cifrada en este dispositivo con PBKDF2 (600.000 iteraciones) + AES-256-GCM.
//   Nunca se envía a ningún servidor.
import * as secp from './vendor/noble-secp256k1-2.1.0.js';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const UNIT = 100_000_000;
export const MIN_FEE = 1_000;
export const MAX_MEMO = 80;

// ---------- utilidades ----------
export const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const fromHex = (h) => {
  if (!/^([0-9a-f]{2})*$/i.test(h)) throw new Error('Hexadecimal inválido');
  return Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));
};
const concat = (...arrs) => {
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrs) out.set(a, (o += a.length) - a.length);
  return out;
};
export const sha256 = async (bytes) => new Uint8Array(await subtle.digest('SHA-256', bytes));
const sha256Hex = async (bytes) => toHex(await sha256(bytes));

// ---------- claves y direcciones ----------
// Prefijo DER fijo de SubjectPublicKeyInfo para secp256k1 sin comprimir (lo que exporta Node como 'spki').
const SPKI_PREFIX = fromHex('3056301006072a8648ce3d020106052b8104000a034200');

export function newPrivateKey() {
  return secp.utils.randomPrivateKey();
}

export function publicKeySpkiHex(priv) {
  return toHex(concat(SPKI_PREFIX, secp.getPublicKey(priv, false)));
}

export async function addressFromSpkiHex(spkiHex) {
  const body = (await sha256Hex(fromHex(spkiHex))).slice(0, 40);
  return 'WKA' + body + (await sha256Hex(enc.encode(body))).slice(0, 8);
}

export async function isValidAddress(a) {
  if (typeof a !== 'string' || !/^WKA[0-9a-f]{48}$/.test(a)) return false;
  return a.slice(43) === (await sha256Hex(enc.encode(a.slice(3, 43)))).slice(0, 8);
}

export function parsePrivateKey(hex) {
  const clean = String(hex).trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(clean)) throw new Error('La clave privada debe tener 64 caracteres hexadecimales');
  const key = fromHex(clean);
  if (!secp.utils.isValidPrivateKey(key)) throw new Error('Clave privada fuera de rango');
  return key;
}

// ---------- firmas ----------
// DER: SEQUENCE { INTEGER r, INTEGER s } (formato que verifica OpenSSL en los nodos)
function derInt(n) {
  let b = fromHex(n.toString(16).padStart(64, '0'));
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  b = b.slice(i);
  if (b[0] & 0x80) b = concat(Uint8Array.of(0), b);
  return concat(Uint8Array.of(0x02, b.length), b);
}
function toDER(sig) {
  const body = concat(derInt(sig.r), derInt(sig.s));
  return concat(Uint8Array.of(0x30, body.length), body);
}

// Mismo orden y formato que Transaction.payload() del nodo
export function txPayload(tx, chainId) {
  return JSON.stringify([chainId, tx.type, tx.from, tx.to, tx.amount, tx.fee, tx.nonce, tx.timestamp, tx.memo, tx.asset ?? null, tx.publicKey]);
}

export async function signTransaction({ priv, from, publicKey, to, amount, fee, nonce, memo = '', chainId }) {
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error('Monto inválido');
  if (!Number.isSafeInteger(fee) || fee < MIN_FEE) throw new Error('Comisión demasiado baja');
  if ([...memo].length > MAX_MEMO) throw new Error(`La nota no puede pasar de ${MAX_MEMO} caracteres`);
  if (!(await isValidAddress(to))) throw new Error('La dirección de destino no es válida (revisa que esté completa)');
  if (to === from) throw new Error('No puedes enviarte WKA a ti mismo');
  const tx = { type: 'transfer', from, to, amount, fee, nonce, timestamp: Date.now(), memo, asset: null, publicKey, signature: null };
  return signRaw(tx, priv, chainId);
}

async function signRaw(tx, priv, chainId) {
  const hash = await sha256(enc.encode(txPayload(tx, chainId)));
  const sig = await secp.signAsync(hash, priv); // RFC 6979 determinista, s bajo
  tx.signature = toHex(toDER(sig));
  return tx;
}

// Reclamar un Tocapu Guardián: quema `burn` unidades de WKA (lo fija la red) y la pieza llega a tu dirección
export async function signTocapuClaim({ priv, from, publicKey, fee, nonce, burn, chainId }) {
  if (!Number.isSafeInteger(fee) || fee < MIN_FEE) throw new Error('Comisión demasiado baja');
  const tx = { type: 'claim', from, to: from, amount: burn, fee, nonce, timestamp: Date.now(), memo: '', asset: null, publicKey, signature: null };
  return signRaw(tx, priv, chainId);
}

// Transferir un Tocapu (no mueve WKA, solo la pieza)
export async function signTocapuTransfer({ priv, from, publicKey, to, id, fee, nonce, chainId }) {
  if (!Number.isSafeInteger(id) || id < 0) throw new Error('Número de Tocapu inválido');
  if (!Number.isSafeInteger(fee) || fee < MIN_FEE) throw new Error('Comisión demasiado baja');
  if (!(await isValidAddress(to))) throw new Error('La dirección de destino no es válida');
  if (to === from) throw new Error('No puedes enviártelo a ti mismo');
  const tx = { type: 'nft', from, to, amount: 0, fee, nonce, timestamp: Date.now(), memo: '', asset: id, publicKey, signature: null };
  return signRaw(tx, priv, chainId);
}

// ---------- cifrado local (bóveda) ----------
const PBKDF2_ITER = 600_000;

async function deriveKey(password, salt) {
  const base = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITER }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptVault(priv, password) {
  if (typeof password !== 'string' || password.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres');
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, priv));
  return { v: 1, kdf: 'pbkdf2-sha256', iter: PBKDF2_ITER, salt: toHex(salt), iv: toHex(iv), ct: toHex(ct) };
}

export async function decryptVault(vault, password) {
  const key = await deriveKey(password, fromHex(vault.salt));
  try {
    return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: fromHex(vault.iv) }, key, fromHex(vault.ct)));
  } catch {
    throw new Error('Contraseña incorrecta');
  }
}

// ---------- montos ----------
export function toUnits(text) {
  const s = String(text).trim().replace(',', '.');
  if (!/^\d+(\.\d{1,8})?$/.test(s)) throw new Error('Monto inválido (máximo 8 decimales)');
  const [i, f = ''] = s.split('.');
  const n = Number(i) * UNIT + Number(f.padEnd(8, '0'));
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('Monto inválido');
  return n;
}

export function formatWKA(units, maxDecimals = 8) {
  return (units / UNIT).toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: maxDecimals });
}

// ---------- solicitudes de pago (código QR) ----------
// Formato: willka:WKA…?monto=5&nota=Factura%20123
export function paymentUri(address, amountText, memo) {
  const q = new URLSearchParams();
  if (amountText) q.set('monto', amountText);
  if (memo) q.set('nota', memo);
  const qs = q.toString();
  return `willka:${address}${qs ? '?' + qs : ''}`;
}

export function parsePaymentUri(text) {
  const t = String(text).trim();
  const m = t.match(/^(?:willka:)?(WKA[0-9a-f]{48})(?:\?(.*))?$/i);
  if (!m) return null;
  const q = new URLSearchParams(m[2] || '');
  return { address: m[1], amount: q.get('monto') || '', memo: q.get('nota') || '' };
}
