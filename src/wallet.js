// Wallets: un par de claves secp256k1 y su dirección WKA.
// La clave privada se guarda CIFRADA con tu contraseña (scrypt + AES-256-GCM).
// Sin la contraseña nadie puede usar el archivo, ni siquiera tú: no se puede recuperar.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { generateKeyPair, publicKeyFromPrivateKey, addressFromPublicKey } = require('./crypto');
const Transaction = require('./transaction');

const NAME_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const MIN_PASSWORD = 8;
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, keylen: 32 };

function deriveKey(password, salt, params) {
  return crypto.scryptSync(password, salt, params.keylen, { N: params.N, r: params.r, p: params.p, maxmem: 256 * 1024 * 1024 });
}

function encrypt(privateKeyHex, password) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(password, salt, SCRYPT);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(privateKeyHex, 'hex')), cipher.final()]);
  return {
    kdf: 'scrypt',
    kdfparams: { ...SCRYPT, salt: salt.toString('hex') },
    cipher: 'aes-256-gcm',
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    ciphertext: ciphertext.toString('hex'),
  };
}

function decrypt(enc, password) {
  const { salt, ...params } = enc.kdfparams;
  const key = deriveKey(password, Buffer.from(salt, 'hex'), params);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(enc.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(enc.tag, 'hex'));
  try {
    return Buffer.concat([decipher.update(Buffer.from(enc.ciphertext, 'hex')), decipher.final()]).toString('hex');
  } catch {
    throw new Error('Contraseña incorrecta');
  }
}

class Wallet {
  constructor(privateKey) {
    this.privateKey = privateKey;
    this.publicKey = publicKeyFromPrivateKey(privateKey);
    this.address = addressFromPublicKey(this.publicKey);
  }

  static create() {
    return new Wallet(generateKeyPair().privateKey);
  }

  // Clave privada "cruda" de 32 bytes en hex: formato estándar para mover la wallet entre
  // la CLI y la wallet web. Quien tenga este texto controla los fondos.
  exportRawPrivateKey() {
    const key = crypto.createPrivateKey({ key: Buffer.from(this.privateKey, 'hex'), format: 'der', type: 'pkcs8' });
    return Buffer.from(key.export({ format: 'jwk' }).d, 'base64url').toString('hex').padStart(64, '0');
  }

  static fromRawPrivateKey(hex) {
    const clean = String(hex).trim().toLowerCase().replace(/^0x/, '');
    if (!/^[0-9a-f]{64}$/.test(clean)) throw new Error('La clave privada debe tener 64 caracteres hexadecimales');
    // PKCS#8 { version 0, ecPublicKey + secp256k1, ECPrivateKey { 1, clave } }
    const der = Buffer.concat([Buffer.from('303e020100301006072a8648ce3d020106052b8104000a042730250201010420', 'hex'), Buffer.from(clean, 'hex')]);
    const key = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }); // valida el rango
    return new Wallet(key.export({ format: 'der', type: 'pkcs8' }).toString('hex'));
  }

  createTransaction(to, amount, fee, nonce, memo = '') {
    return new Transaction({ from: this.address, to, amount, fee, nonce, memo }).signWith(this);
  }

  static fileFor(dir, name) {
    if (!NAME_RE.test(name)) throw new Error('Nombre de wallet inválido (usa letras, números, - o _)');
    return path.join(dir, `${name}.json`);
  }

  static checkPassword(password) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
      throw new Error(`La contraseña debe tener al menos ${MIN_PASSWORD} caracteres`);
    }
  }

  // Guarda la wallet cifrada. overwrite=true solo se usa al cifrar una wallet antigua.
  save(dir, name, password, { overwrite = false } = {}) {
    Wallet.checkPassword(password);
    const file = Wallet.fileFor(dir, name);
    if (!overwrite && fs.existsSync(file)) throw new Error(`Ya existe una wallet llamada "${name}"`);
    fs.mkdirSync(dir, { recursive: true });
    const data = { version: 2, name, address: this.address, publicKey: this.publicKey, crypto: encrypt(this.privateKey, password) };
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
    return file;
  }

  static readFile(dir, name) {
    const file = Wallet.fileFor(dir, name);
    if (!fs.existsSync(file)) throw new Error(`No existe la wallet "${name}"`);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    // Migración: wallets creadas cuando la moneda se llamaba QuriCoin (direcciones "QURI…").
    // La clave es la misma; solo se recalcula la dirección pública con el prefijo nuevo.
    if (data.publicKey && data.address && data.address.startsWith('QURI')) {
      data.legacyAddress = data.address;
      data.address = addressFromPublicKey(data.publicKey);
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, file);
    }
    return data;
  }

  static isEncrypted(dir, name) {
    return Boolean(Wallet.readFile(dir, name).crypto);
  }

  // Solo la dirección: no necesita contraseña
  static readAddress(dir, name) {
    const data = Wallet.readFile(dir, name);
    if (!data.publicKey) throw new Error(`El archivo de la wallet "${name}" está incompleto`);
    const address = addressFromPublicKey(data.publicKey);
    if (data.address && data.address !== address) throw new Error(`El archivo de la wallet "${name}" está corrupto`);
    return address;
  }

  static load(dir, name, password) {
    const data = Wallet.readFile(dir, name);
    let privateKey = data.privateKey; // wallets antiguas sin cifrar
    if (data.crypto) {
      if (!password) throw new Error(`La wallet "${name}" está cifrada: falta la contraseña`);
      privateKey = decrypt(data.crypto, password);
    }
    const wallet = new Wallet(privateKey);
    if (data.address && data.address !== wallet.address) throw new Error(`El archivo de la wallet "${name}" está corrupto`);
    return wallet;
  }

  static list(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const name = f.slice(0, -5);
        try {
          return { name, address: Wallet.readAddress(dir, name), encrypted: Wallet.isEncrypted(dir, name) };
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }
}

module.exports = Wallet;
