// Transacciones de WillkaCoin (modelo de cuentas con nonce, como Ethereum).
// - "transfer": envía WKA; firmada por el remitente; el nonce evita que se repita (replay).
// - "coinbase": la recompensa del minero; no lleva firma y su nonce es la altura del bloque.
// - "claim":    reclama un Tocapu Guardián quemando TOCAPU_CLAIM_BURN (to = from, amount = quema).
// - "nft":      transfiere un Tocapu (asset = número de pieza, amount = 0).
// La firma incluye el CHAIN_ID de la red: una transacción de testnet no vale en mainnet y viceversa.
const { sha256, sign, verify, addressFromPublicKey, isValidAddress } = require('./crypto');
const { MIN_FEE, CHAIN_ID, MAX_MEMO_LENGTH, TOCAPU_CLAIM_BURN, TOCAPU_TOTAL } = require('./config');

const SIGNED_TYPES = new Set(['transfer', 'claim', 'nft']);

class Transaction {
  constructor({ type = 'transfer', from = null, to, amount, fee = 0, nonce = 0, timestamp = Date.now(), memo = '', asset = null, publicKey = null, signature = null }) {
    this.type = type;
    this.from = from;
    this.to = to;
    this.amount = amount;
    this.fee = fee;
    this.nonce = nonce;
    this.timestamp = timestamp;
    this.memo = memo;
    this.asset = asset;
    this.publicKey = publicKey;
    this.signature = signature;
  }

  static from(obj) {
    return obj instanceof Transaction ? obj : new Transaction(obj);
  }

  static coinbase(to, amount, height) {
    return new Transaction({ type: 'coinbase', from: null, to, amount, fee: 0, nonce: height });
  }

  // Lo que se firma: la red + todos los campos excepto la firma
  payload() {
    return JSON.stringify([CHAIN_ID, this.type, this.from, this.to, this.amount, this.fee, this.nonce, this.timestamp, this.memo, this.asset, this.publicKey]);
  }

  get id() {
    if (!this._id || this._idSig !== this.signature) {
      this._id = sha256(this.payload() + (this.signature || ''));
      this._idSig = this.signature;
    }
    return this._id;
  }

  signWith(wallet) {
    if (!SIGNED_TYPES.has(this.type)) throw new Error('Este tipo de transacción no se firma');
    if (wallet.address !== this.from) throw new Error('La wallet no corresponde al remitente');
    this.publicKey = wallet.publicKey;
    this.signature = sign(this.payload(), wallet.privateKey);
    return this;
  }

  // Validación que no depende del estado de la cadena. Lanza un Error si algo falla.
  validateStructure() {
    if (this.type !== 'coinbase' && !SIGNED_TYPES.has(this.type)) throw new Error(`Tipo de transacción desconocido: ${this.type}`);
    if (!isValidAddress(this.to)) throw new Error('Dirección de destino inválida');
    if (!Number.isSafeInteger(this.amount) || this.amount < 0) throw new Error('El monto debe ser un entero positivo');
    if (!Number.isSafeInteger(this.fee) || this.fee < 0) throw new Error('La comisión debe ser un entero >= 0');
    if (!Number.isSafeInteger(this.nonce) || this.nonce < 0) throw new Error('Nonce inválido');
    if (!Number.isSafeInteger(this.timestamp)) throw new Error('Timestamp inválido');
    if (typeof this.memo !== 'string' || [...this.memo].length > MAX_MEMO_LENGTH) throw new Error(`La nota no puede pasar de ${MAX_MEMO_LENGTH} caracteres`);

    if (this.type === 'nft') {
      if (!Number.isSafeInteger(this.asset) || this.asset < 0 || this.asset >= TOCAPU_TOTAL) throw new Error('Número de Tocapu inválido');
      if (this.amount !== 0) throw new Error('Transferir un Tocapu no mueve WKA (monto 0)');
    } else if (this.asset !== null) {
      throw new Error('Solo las transferencias de Tocapu llevan número de pieza');
    }
    if (this.type === 'transfer' && this.amount <= 0) throw new Error('El monto debe ser un entero positivo');
    if (this.type === 'claim') {
      if (this.to !== this.from) throw new Error('El reclamo de un Tocapu es para tu propia dirección');
      // El monto exacto depende de cuántos se han reclamado (precio por tramos): lo verifica el estado
      if (this.amount < TOCAPU_CLAIM_BURN || this.amount % TOCAPU_CLAIM_BURN !== 0) throw new Error('Monto de quema inválido para reclamar un Tocapu');
    }

    if (this.type === 'coinbase') {
      if (this.amount <= 0 || this.from !== null || this.fee !== 0 || this.memo !== '' || this.publicKey !== null || this.signature !== null) {
        throw new Error('Coinbase mal formada');
      }
      return;
    }

    if (this.fee < MIN_FEE) throw new Error(`La comisión mínima es ${MIN_FEE} unidades (0.00001 WKA)`);
    if (!isValidAddress(this.from)) throw new Error('Dirección de origen inválida');
    if (this.type !== 'claim' && this.from === this.to) throw new Error('No puedes enviarte a ti mismo');
    if (!this.publicKey || !this.signature) throw new Error('La transacción no está firmada');
    if (addressFromPublicKey(this.publicKey) !== this.from) throw new Error('La clave pública no corresponde al remitente');
    if (!verify(this.payload(), this.signature, this.publicKey)) throw new Error('Firma inválida');
  }

  toJSON() {
    return {
      id: this.id,
      type: this.type,
      from: this.from,
      to: this.to,
      amount: this.amount,
      fee: this.fee,
      nonce: this.nonce,
      timestamp: this.timestamp,
      memo: this.memo,
      asset: this.asset,
      publicKey: this.publicKey,
      signature: this.signature,
    };
  }
}

module.exports = Transaction;
