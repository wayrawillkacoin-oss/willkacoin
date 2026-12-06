// Bloques con raíz de Merkle y prueba de trabajo (hash SHA-256 por debajo del target).
const { sha256 } = require('./crypto');
const { meetsTarget, isValidTarget } = require('./pow');
const Transaction = require('./transaction');

// Encabezado del bloque: lo único que se hashea al minar. El nonce va al final para poder
// precalcular el resto una sola vez (minado mucho más rápido).
function headerPrefix(b, merkleRoot) {
  return `WKA|${b.index}|${b.timestamp}|${b.previousHash}|${merkleRoot}|${b.target}|`;
}

class Block {
  constructor({ index, timestamp, transactions = [], previousHash, target, nonce = 0, hash = null }) {
    this.index = index;
    this.timestamp = timestamp;
    this.transactions = transactions.map((t) => Transaction.from(t));
    this.previousHash = previousHash;
    this.target = target;
    this.nonce = nonce;
    this.hash = hash || this.calculateHash();
  }

  static from(obj) {
    return obj instanceof Block ? obj : new Block(obj);
  }

  static merkleLayers(ids) {
    const layers = [ids.length ? ids : [sha256('')]];
    while (layers[layers.length - 1].length > 1) {
      const layer = layers[layers.length - 1];
      const next = [];
      for (let i = 0; i < layer.length; i += 2) next.push(sha256(layer[i] + (layer[i + 1] ?? layer[i])));
      layers.push(next);
    }
    return layers;
  }

  merkleRoot() {
    const layers = Block.merkleLayers(this.transactions.map((t) => t.id));
    return layers[layers.length - 1][0];
  }

  // Prueba de inclusión de una transacción (para wallets ligeras / SPV)
  merkleProof(txId) {
    const ids = this.transactions.map((t) => t.id);
    let pos = ids.indexOf(txId);
    if (pos < 0) return null;
    const layers = Block.merkleLayers(ids);
    const branch = [];
    for (let l = 0; l < layers.length - 1; l++) {
      const layer = layers[l];
      const isRight = pos % 2 === 1;
      const sibling = isRight ? layer[pos - 1] : layer[pos + 1] ?? layer[pos];
      branch.push({ hash: sibling, side: isRight ? 'left' : 'right' });
      pos = Math.floor(pos / 2);
    }
    return branch;
  }

  static verifyMerkleProof(txId, branch, merkleRoot) {
    let h = txId;
    for (const { hash, side } of branch) h = side === 'left' ? sha256(hash + h) : sha256(h + hash);
    return h === merkleRoot;
  }

  header() {
    return { index: this.index, timestamp: this.timestamp, previousHash: this.previousHash, merkleRoot: this.merkleRoot(), target: this.target, nonce: this.nonce, hash: this.hash };
  }

  calculateHash() {
    return sha256(headerPrefix(this, this.merkleRoot()) + this.nonce);
  }

  mine() {
    const prefix = headerPrefix(this, this.merkleRoot());
    let nonce = 0;
    let hash = sha256(prefix + nonce);
    while (!meetsTarget(hash, this.target)) hash = sha256(prefix + ++nonce);
    this.nonce = nonce;
    this.hash = hash;
    return this;
  }

  hasValidProof() {
    return isValidTarget(this.target) && Number.isSafeInteger(this.nonce) && this.nonce >= 0 && this.hash === this.calculateHash() && meetsTarget(this.hash, this.target);
  }
}

Block.headerPrefix = headerPrefix;
module.exports = Block;
