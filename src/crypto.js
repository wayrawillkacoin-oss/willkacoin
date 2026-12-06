// Primitivas criptográficas: SHA-256, claves secp256k1 (la misma curva que Bitcoin),
// firmas ECDSA y direcciones WKA con checksum. Solo usa el módulo nativo de Node.
const crypto = require('crypto');
const { ADDRESS_PREFIX } = require('./config');

const ADDRESS_RE = new RegExp(`^${ADDRESS_PREFIX}[0-9a-f]{48}$`);

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function generateKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'secp256k1',
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
  return { publicKey: publicKey.toString('hex'), privateKey: privateKey.toString('hex') };
}

function publicKeyFromPrivateKey(privateKeyHex) {
  const key = crypto.createPrivateKey({ key: Buffer.from(privateKeyHex, 'hex'), format: 'der', type: 'pkcs8' });
  return crypto.createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('hex');
}

// Dirección = "WKA" + 40 hex del hash de la clave pública + 8 hex de checksum
function addressFromPublicKey(publicKeyHex) {
  const body = sha256(Buffer.from(publicKeyHex, 'hex')).slice(0, 40);
  return ADDRESS_PREFIX + body + sha256(body).slice(0, 8);
}

function isValidAddress(address) {
  if (typeof address !== 'string' || !ADDRESS_RE.test(address)) return false;
  const body = address.slice(ADDRESS_PREFIX.length, ADDRESS_PREFIX.length + 40);
  return address.slice(ADDRESS_PREFIX.length + 40) === sha256(body).slice(0, 8);
}

function sign(message, privateKeyHex) {
  const key = crypto.createPrivateKey({ key: Buffer.from(privateKeyHex, 'hex'), format: 'der', type: 'pkcs8' });
  return crypto.sign('sha256', Buffer.from(message), key).toString('hex');
}

function verify(message, signatureHex, publicKeyHex) {
  try {
    const key = crypto.createPublicKey({ key: Buffer.from(publicKeyHex, 'hex'), format: 'der', type: 'spki' });
    return crypto.verify('sha256', Buffer.from(message), key, Buffer.from(signatureHex, 'hex'));
  } catch {
    return false;
  }
}

module.exports = { sha256, generateKeyPair, publicKeyFromPrivateKey, addressFromPublicKey, isValidAddress, sign, verify, ADDRESS_RE };
