// La cadena de bloques de WillkaCoin: validación completa, saldos, mempool,
// minería, ajuste de dificultad, halving y resolución de forks (más trabajo acumulado gana).
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const { sha256 } = require('./crypto');
const { lwma, workOf, difficultyOf, toBig } = require('./pow');
const Block = require('./block');
const Transaction = require('./transaction');

let cachedGenesis = null;

// Target del primer bloque de la Era Andina: DIFF1 / V2_START_DIFFICULTY (sin pasar del máximo permitido)
const V2_START_TARGET = (() => {
  let t = toBig(cfg.DIFF1_TARGET) / BigInt(cfg.V2_START_DIFFICULTY);
  if (t > toBig(cfg.MAX_TARGET)) t = toBig(cfg.MAX_TARGET);
  return t.toString(16).padStart(64, '0');
})();

class Blockchain {
  constructor() {
    this.chain = [Blockchain.genesis()];
    this.mempool = [];
    this.state = Blockchain.computeState(this.chain);
  }

  // ---------- Reglas de consenso (estáticas: no dependen de la instancia) ----------

  static genesis() {
    if (!cachedGenesis) {
      cachedGenesis = new Block({
        index: 0,
        timestamp: cfg.GENESIS_TIMESTAMP,
        transactions: [],
        previousHash: sha256(cfg.GENESIS_MESSAGE),
        target: cfg.INITIAL_TARGET,
      }).mine();
    }
    return Block.from(JSON.parse(JSON.stringify(cachedGenesis)));
  }

  // Recompensa del bloque `height`: era de lanzamiento, luego 1 WKA (v1) y desde V2_HEIGHT la Era Andina.
  static blockReward(height) {
    if (height < 1) return 0; // el génesis no emite monedas
    if (height <= cfg.LAUNCH_ERA_BLOCKS) return cfg.LAUNCH_ERA_REWARD;
    if (height >= cfg.V2_HEIGHT) {
      const h2 = Math.floor((height - cfg.V2_HEIGHT) / cfg.V2_HALVING_INTERVAL);
      return h2 >= 64 ? 0 : Math.floor(cfg.V2_REWARD / 2 ** h2);
    }
    const halvings = Math.floor((height - 1 - cfg.LAUNCH_ERA_BLOCKS) / cfg.HALVING_INTERVAL);
    if (halvings >= 64) return 0;
    return Math.floor(cfg.INITIAL_REWARD / 2 ** halvings);
  }

  // Target que DEBE tener el bloque número `index`: LWMA sobre los últimos LWMA_WINDOW bloques.
  // El génesis tiene una fecha fija anterior al lanzamiento: no cuenta para medir la velocidad real.
  static expectedTarget(chain, index) {
    const prev = chain[index - 1];
    if (!cfg.RETARGET) return prev.target;
    // Era Andina: el primer bloque arranca con una dificultad fija y desde ahí LWMA solo mira
    // bloques de la nueva era (los de 10 s no sirven para medir el ritmo de 60 s).
    if (index === cfg.V2_HEIGHT) return V2_START_TARGET;
    const floor = index > cfg.V2_HEIGHT ? cfg.V2_HEIGHT : 1;
    const start = Math.max(floor, index - 1 - cfg.LWMA_WINDOW);
    const window = chain.slice(start, index);
    if (window.length < 2) return prev.target;
    return lwma(window, cfg.blockTimeAt(index));
  }

  // Mediana de los timestamps de los últimos bloques: evita que un minero manipule el reloj.
  static medianTimePast(chain, index) {
    const times = chain
      .slice(Math.max(0, index - cfg.MEDIAN_TIME_SPAN), index)
      .map((b) => b.timestamp)
      .sort((a, b) => a - b);
    return times[Math.floor(times.length / 2)];
  }

  static totalWork(chain) {
    return chain.reduce((sum, b) => sum + workOf(b.target), 0n);
  }

  // tocapus: número de pieza → { owner, block, seed }   ·   guardians: cuántos Guardianes se reclamaron
  // claimed: direcciones que ya reclamaron (uno por dirección)
  static emptyState() {
    return { balances: new Map(), nonces: new Map(), supply: 0, tocapus: new Map(), guardians: 0, claimed: new Set(), reveals: new Map() };
  }

  static cloneState(s) {
    return {
      balances: new Map(s.balances),
      nonces: new Map(s.nonces),
      supply: s.supply,
      tocapus: new Map([...s.tocapus].map(([k, v]) => [k, { ...v }])),
      guardians: s.guardians,
      claimed: new Set(s.claimed),
      reveals: new Map([...s.reveals].map(([h, list]) => [h, list.map((r) => ({ ...r }))])),
    };
  }

  // ---------- Tocapus Génesis ----------
  // #0 "Inti": para quien mine el bloque 1.
  // #1..#TOCAPU_MINER_PIECES "Oro": para quien mine cada bloque múltiplo de TOCAPU_MINER_EVERY.
  // Siguientes TOCAPU_GUARDIANS "Guardianes": reclamables desde TOCAPU_CLAIM_OPEN, quemando WKA.
  static minerTocapuFor(height) {
    if (height === 1) return 0;
    const every = cfg.TOCAPU_MINER_EVERY;
    if (every && height % every === 0 && height / every <= cfg.TOCAPU_MINER_PIECES) return height / every;
    return null;
  }

  static tocapuKind(id) {
    if (id === 0) return 'inti';
    if (id <= cfg.TOCAPU_MINER_PIECES) return 'oro';
    return 'guardian';
  }

  static credit(state, address, amount) {
    state.balances.set(address, (state.balances.get(address) || 0) + amount);
  }

  // Aplica una transacción firmada (transfer, claim o nft) en el bloque de altura `height`.
  // `blockHash` solo se conoce al aplicar un bloque real; da la semilla del arte de los Guardianes.
  static applyTransfer(state, tx, height, blockHash = null) {
    tx.validateStructure();
    if (tx.type === 'coinbase') throw new Error('Se esperaba una transacción firmada');
    const expectedNonce = state.nonces.get(tx.from) || 0;
    if (tx.nonce !== expectedNonce) throw new Error(`Nonce incorrecto (esperado ${expectedNonce}, recibido ${tx.nonce})`);
    const balance = state.balances.get(tx.from) || 0;
    const cost = tx.amount + tx.fee;
    if (balance < cost) throw new Error('Saldo insuficiente');

    if (tx.type === 'claim') {
      if (height < cfg.TOCAPU_CLAIM_OPEN) throw new Error(`Los Tocapus Guardianes se reclaman desde el bloque ${cfg.TOCAPU_CLAIM_OPEN}`);
      if (state.guardians >= cfg.TOCAPU_GUARDIANS) throw new Error('Ya se reclamaron todos los Tocapus Guardianes');
      if (state.claimed.has(tx.from)) throw new Error('Esta dirección ya reclamó su Tocapu');
      const burn = cfg.tocapuBurnFor(state.guardians);
      if (tx.amount !== burn) throw new Error(`El precio actual de un Guardián es ${burn / 1e8} WKA (quema)`);
    }
    if (tx.type === 'nft') {
      const piece = state.tocapus.get(tx.asset);
      if (!piece) throw new Error(`El Tocapu #${tx.asset} todavía no existe`);
      if (piece.owner !== tx.from) throw new Error(`El Tocapu #${tx.asset} no te pertenece`);
    }

    state.balances.set(tx.from, balance - cost);
    state.nonces.set(tx.from, expectedNonce + 1);
    if (tx.type === 'transfer') {
      Blockchain.credit(state, tx.to, tx.amount);
    } else if (tx.type === 'claim') {
      const id = 1 + cfg.TOCAPU_MINER_PIECES + state.guardians;
      state.guardians++;
      state.claimed.add(tx.from);
      state.supply -= tx.amount; // la quema saca WKA de circulación para siempre
      // El arte NO se decide en este bloque: se revela TOCAPU_REVEAL_DELAY bloques después, con el hash de ese
      // bloque futuro. Así ni quien reclama ni el minero de este bloque pueden elegir una pieza rara.
      const revealAt = height + cfg.TOCAPU_REVEAL_DELAY;
      state.tocapus.set(id, { owner: tx.from, block: height, seed: null, revealAt });
      if (!state.reveals.has(revealAt)) state.reveals.set(revealAt, []);
      state.reveals.get(revealAt).push({ id, txId: tx.id });
    } else if (tx.type === 'nft') {
      state.tocapus.get(tx.asset).owner = tx.to;
    }
  }

  // Aplica un bloque sobre `state` (lo modifica). Lanza un Error si el bloque es inválido.
  static applyBlock(state, block, prev, expectedTarget, medianTime) {
    if (block.index !== prev.index + 1) throw new Error(`Bloque ${block.index}: índice incorrecto`);
    if (block.previousHash !== prev.hash) throw new Error(`Bloque ${block.index}: no enlaza con el bloque anterior`);
    if (block.target !== expectedTarget) throw new Error(`Bloque ${block.index}: dificultad incorrecta`);
    if (!block.hasValidProof()) throw new Error(`Bloque ${block.index}: prueba de trabajo o hash inválidos`);
    if (!Number.isSafeInteger(block.timestamp) || block.timestamp <= medianTime) throw new Error(`Bloque ${block.index}: timestamp inválido`);
    if (block.timestamp > Date.now() + cfg.MAX_FUTURE_DRIFT_MS) throw new Error(`Bloque ${block.index}: timestamp en el futuro`);
    if (block.transactions.length > cfg.MAX_TX_PER_BLOCK + 1) throw new Error(`Bloque ${block.index}: demasiadas transacciones`);

    let fees = 0;
    let coinbase = null;
    const seen = new Set();
    const claims = block.transactions.filter((t) => t.type === 'claim').length;
    if (claims > cfg.TOCAPU_MAX_CLAIMS_PER_BLOCK) throw new Error(`Bloque ${block.index}: demasiados reclamos de Tocapus (máximo ${cfg.TOCAPU_MAX_CLAIMS_PER_BLOCK})`);
    block.transactions.forEach((tx, i) => {
      if (seen.has(tx.id)) throw new Error(`Bloque ${block.index}: transacción duplicada`);
      seen.add(tx.id);
      if (tx.type === 'coinbase') {
        if (i !== 0) throw new Error(`Bloque ${block.index}: la coinbase debe ser la primera transacción`);
        tx.validateStructure();
        if (tx.nonce !== block.index) throw new Error(`Bloque ${block.index}: coinbase con altura incorrecta`);
        coinbase = tx;
      } else {
        try {
          Blockchain.applyTransfer(state, tx, block.index, block.hash);
        } catch (e) {
          throw new Error(`Bloque ${block.index}: ${e.message}`);
        }
        fees += tx.fee;
      }
    });

    const reward = Math.min(Blockchain.blockReward(block.index), cfg.MAX_SUPPLY - state.supply);
    const paid = coinbase ? coinbase.amount : 0;
    if (paid > reward + fees) throw new Error(`Bloque ${block.index}: la coinbase paga más de lo permitido`);
    if (coinbase) Blockchain.credit(state, coinbase.to, coinbase.amount);
    state.supply += paid - fees; // si el minero cobra menos de las comisiones, esa parte se quema
    // Tocapus para el minero (#0 en el bloque 1; piezas de Oro en los múltiplos de 100 de la era de lanzamiento)
    const piece = Blockchain.minerTocapuFor(block.index);
    if (coinbase && piece !== null) state.tocapus.set(piece, { owner: coinbase.to, block: block.index, seed: block.hash });
    // Revelación del arte de los Guardianes reclamados hace TOCAPU_REVEAL_DELAY bloques
    for (const { id, txId } of state.reveals.get(block.index) || []) {
      const t = state.tocapus.get(id);
      t.seed = sha256(block.hash + txId);
      delete t.revealAt;
    }
    state.reveals.delete(block.index);
  }

  // Revalida la cadena completa desde el génesis y devuelve el estado resultante.
  static computeState(chain) {
    if (!chain.length || chain[0].hash !== Blockchain.genesis().hash || !chain[0].hasValidProof()) {
      throw new Error(`El bloque génesis no es el de ${cfg.NAME}`);
    }
    const state = Blockchain.emptyState();
    for (let i = 1; i < chain.length; i++) {
      Blockchain.applyBlock(state, chain[i], chain[i - 1], Blockchain.expectedTarget(chain, i), Blockchain.medianTimePast(chain, i));
    }
    return state;
  }

  static isValidChain(chain) {
    try {
      Blockchain.computeState(chain.map((b) => Block.from(b)));
      return { valid: true };
    } catch (e) {
      return { valid: false, error: e.message };
    }
  }

  // ---------- Consultas ----------

  get latest() {
    return this.chain[this.chain.length - 1];
  }

  get height() {
    return this.chain.length - 1;
  }

  getBalance(address) {
    return this.state.balances.get(address) || 0;
  }

  getNonce(address) {
    return this.state.nonces.get(address) || 0;
  }

  pendingFrom(address) {
    return this.mempool.filter((tx) => tx.from === address);
  }

  nextNonce(address) {
    return this.getNonce(address) + this.pendingFrom(address).length;
  }

  availableBalance(address) {
    return this.pendingFrom(address).reduce((bal, tx) => bal - tx.amount - tx.fee, this.getBalance(address));
  }

  findTransaction(id) {
    for (const block of this.chain) {
      const tx = block.transactions.find((t) => t.id === id);
      if (tx) return { block: block.index, tx };
    }
    const pending = this.mempool.find((t) => t.id === id);
    return pending ? { block: null, tx: pending } : null;
  }

  info() {
    const next = this.chain.length;
    return {
      name: cfg.NAME,
      ticker: cfg.TICKER,
      height: this.height,
      latestHash: this.latest.hash,
      nextDifficulty: difficultyOf(Blockchain.expectedTarget(this.chain, next)),
      nextTarget: Blockchain.expectedTarget(this.chain, next),
      nextReward: Math.min(Blockchain.blockReward(next), cfg.MAX_SUPPLY - this.state.supply),
      supply: this.state.supply,
      maxSupply: cfg.MAX_SUPPLY,
      minFee: cfg.MIN_FEE,
      blockTimeSec: cfg.blockTimeAt(next) / 1000,
      era: next >= cfg.V2_HEIGHT ? 'andina' : 'v1',
      nextHalvingAt: cfg.V2_HEIGHT + (Math.floor(Math.max(0, next - cfg.V2_HEIGHT) / cfg.V2_HALVING_INTERVAL) + 1) * cfg.V2_HALVING_INTERVAL,
      tocapus: {
        total: cfg.TOCAPU_TOTAL,
        minted: this.state.tocapus.size,
        guardiansLeft: cfg.TOCAPU_GUARDIANS - this.state.guardians,
        claimOpensAt: cfg.TOCAPU_CLAIM_OPEN,
        claimBurn: cfg.tocapuBurnFor(this.state.guardians + this.mempool.filter((t) => t.type === 'claim').length),
        maxClaimsPerBlock: cfg.TOCAPU_MAX_CLAIMS_PER_BLOCK,
        revealDelay: cfg.TOCAPU_REVEAL_DELAY,
      },
      mempool: this.mempool.length,
      totalWork: Blockchain.totalWork(this.chain).toString(), // BigInt → texto para JSON
    };
  }

  // ---------- Mempool ----------

  sortedMempool() {
    return [...this.mempool].sort((a, b) => a.nonce - b.nonce || a.timestamp - b.timestamp);
  }

  addTransaction(txData) {
    const tx = Transaction.from(txData);
    if (tx.type === 'coinbase') throw new Error('Las recompensas de minado no van al mempool');
    if (this.mempool.some((t) => t.id === tx.id) || this.findTransaction(tx.id)) {
      throw new Error('Transacción duplicada');
    }
    if (this.mempool.length >= cfg.MAX_MEMPOOL) throw new Error('La red está congestionada: intenta de nuevo en unos minutos');
    if (tx.type === 'claim') {
      const pendingClaims = this.mempool.filter((t) => t.type === 'claim').length;
      if (this.state.guardians + pendingClaims >= cfg.TOCAPU_GUARDIANS) throw new Error('Ya se reclamaron todos los Tocapus Guardianes (incluidos los pendientes de confirmar)');
    }
    // Simula las pendientes del mismo remitente + la nueva sobre el estado actual
    const temp = Blockchain.cloneState(this.state);
    const next = this.chain.length;
    // Se simulan todas las pendientes (de cualquier remitente): así un pago recibido y aún sin confirmar
    // ya se puede gastar, y el precio de los Tocapus considera los reclamos que están en cola.
    for (const p of this.sortedMempool()) {
      try {
        Blockchain.applyTransfer(temp, p, next);
      } catch {}
    }
    Blockchain.applyTransfer(temp, tx, next);
    this.mempool.push(tx);
    return tx;
  }

  revalidateMempool() {
    const temp = Blockchain.cloneState(this.state);
    const next = this.chain.length;
    this.mempool = this.sortedMempool().filter((tx) => {
      try {
        Blockchain.applyTransfer(temp, tx, next);
        return true;
      } catch {
        return false;
      }
    });
  }

  // ---------- Minería y bloques ----------

  // Elige qué transacciones van al bloque: primero las que pagan más comisión,
  // respetando el orden de nonce de cada remitente (como hacen los mineros de verdad).
  selectTransactions() {
    const queues = new Map();
    for (const tx of this.sortedMempool()) {
      if (!queues.has(tx.from)) queues.set(tx.from, []);
      queues.get(tx.from).push(tx);
    }
    const temp = Blockchain.cloneState(this.state);
    const included = [];
    let fees = 0;
    let claims = 0;
    while (included.length < cfg.MAX_TX_PER_BLOCK && queues.size) {
      let best = null;
      for (const [from, q] of queues) if (!best || q[0].fee > queues.get(best)[0].fee) best = from;
      const tx = queues.get(best).shift();
      if (tx.type === 'claim' && claims >= cfg.TOCAPU_MAX_CLAIMS_PER_BLOCK) {
        queues.delete(best); // espera al siguiente bloque
        continue;
      }
      try {
        Blockchain.applyTransfer(temp, tx, this.chain.length);
        if (tx.type === 'claim') claims++;
        included.push(tx);
        fees += tx.fee;
        if (!queues.get(best).length) queues.delete(best);
      } catch {
        queues.delete(best); // si una falla, las siguientes del mismo remitente tampoco caben
      }
    }
    return { included, fees };
  }

  // Bloque candidato listo para minar (sin prueba de trabajo todavía)
  blockTemplate(minerAddress) {
    const index = this.chain.length;
    const { included, fees } = this.selectTransactions();
    const reward = Math.min(Blockchain.blockReward(index), cfg.MAX_SUPPLY - this.state.supply);
    const transactions = reward + fees > 0 ? [Transaction.coinbase(minerAddress, reward + fees, index), ...included] : included;
    return new Block({
      index,
      timestamp: Math.max(Date.now(), Blockchain.medianTimePast(this.chain, index) + 1),
      transactions,
      previousHash: this.latest.hash,
      target: Blockchain.expectedTarget(this.chain, index),
    });
  }

  // Minado simple en el hilo actual (CLI y pruebas)
  mine(minerAddress) {
    return this.addBlock(this.blockTemplate(minerAddress).mine());
  }

  // Minado en paralelo usando todos los núcleos (lo usa el nodo)
  async mineAsync(minerAddress, onCancelHandle) {
    const { mineParallel } = require('./miner');
    const job = mineParallel(this.blockTemplate(minerAddress));
    if (onCancelHandle) onCancelHandle(job.cancel);
    const block = await job.promise;
    return this.addBlock(block);
  }

  addBlock(blockData) {
    const block = Block.from(blockData);
    const state = Blockchain.cloneState(this.state);
    Blockchain.applyBlock(
      state,
      block,
      this.latest,
      Blockchain.expectedTarget(this.chain, block.index),
      Blockchain.medianTimePast(this.chain, block.index)
    );
    this.chain.push(block);
    this.state = state;
    this.revalidateMempool();
    return block;
  }

  // Primer índice donde dos cadenas dejan de coincidir
  static forkPoint(a, b) {
    let i = 0;
    while (i < a.length && i < b.length && a[i].hash === b[i].hash) i++;
    return i;
  }

  // Confirmaciones de un bloque (cuántos bloques hay encima, contándolo a él)
  confirmations(index) {
    return index == null ? 0 : this.height - index + 1;
  }

  isFinal(index) {
    return this.confirmations(index) >= cfg.FINALITY_CONFIRMATIONS;
  }

  // Regla de consenso: se adopta la cadena válida con más trabajo acumulado,
  // PERO nunca se reescriben más de MAX_REORG_DEPTH bloques (finalidad).
  replaceChain(chainData) {
    const candidate = chainData.map((b) => Block.from(b));
    if (Blockchain.totalWork(candidate) <= Blockchain.totalWork(this.chain)) return false;
    const fork = Blockchain.forkPoint(this.chain, candidate);
    const removed = this.chain.length - fork;
    if (removed > cfg.MAX_REORG_DEPTH) {
      throw new Error(`Rechazada: intentaría reescribir ${removed} bloques ya finales (máximo ${cfg.MAX_REORG_DEPTH})`);
    }
    const state = Blockchain.computeState(candidate); // lanza si no es válida
    const orphaned = this.chain.slice(fork).flatMap((b) => b.transactions).filter((t) => t.type !== 'coinbase');
    this.chain = candidate;
    this.state = state;
    // Si la reorganización reemplazó bloques que ya estaban en el disco, el próximo guardado reescribe el archivo
    if (this._persisted != null && fork < this._persisted) this._rewriteFrom = Math.min(this._rewriteFrom ?? fork, fork);
    // Las transacciones de bloques descartados vuelven al mempool si siguen siendo válidas
    const inChain = new Set(candidate.flatMap((b) => b.transactions.map((t) => t.id)));
    this.mempool = [...this.mempool, ...orphaned.filter((t) => !inChain.has(t.id))];
    this.revalidateMempool();
    return true;
  }

  // ---------- Persistencia ----------
  // Los bloques se guardan en un archivo de "una línea por bloque" (<nombre>.blocks.jsonl).
  // Cada bloque nuevo solo se AGREGA al final: guardar cuesta lo mismo con 10 bloques que con 10 millones.
  // Solo si hubo una reorganización se reescribe el archivo. El mempool va aparte (<nombre>.mempool.json).

  toJSON() {
    return { chain: this.chain, mempool: this.mempool };
  }

  static storagePaths(file) {
    const base = file.replace(/\.json$/, '');
    return { blocks: base + '.blocks.jsonl', mempool: base + '.mempool.json', legacy: file };
  }

  save(file) {
    const p = Blockchain.storagePaths(file);
    fs.mkdirSync(path.dirname(p.blocks), { recursive: true });
    const clean = this._persistFile === p.blocks && this._persisted != null && this._rewriteFrom == null && fs.existsSync(p.blocks) && this._persisted <= this.chain.length;
    if (clean) {
      if (this.chain.length > this._persisted) {
        fs.appendFileSync(p.blocks, this.chain.slice(this._persisted).map((b) => JSON.stringify(b)).join('\n') + '\n');
      }
    } else {
      const tmp = p.blocks + '.tmp';
      fs.writeFileSync(tmp, this.chain.map((b) => JSON.stringify(b)).join('\n') + '\n');
      fs.renameSync(tmp, p.blocks);
    }
    this._persistFile = p.blocks;
    this._persisted = this.chain.length;
    this._rewriteFrom = null;
    const tmpM = p.mempool + '.tmp';
    fs.writeFileSync(tmpM, JSON.stringify(this.mempool));
    fs.renameSync(tmpM, p.mempool);
  }

  static load(file) {
    const p = Blockchain.storagePaths(file);
    const bc = new Blockchain();
    let chainData = null;
    let mempoolData = [];
    let needsRewrite = false;
    if (fs.existsSync(p.blocks)) {
      const lines = fs.readFileSync(p.blocks, 'utf8').split('\n').filter((l) => l.trim());
      chainData = [];
      lines.forEach((line, i) => {
        try {
          chainData.push(JSON.parse(line));
        } catch (e) {
          // Una última línea incompleta significa que el equipo se apagó mientras escribía: se descarta.
          if (i === lines.length - 1) needsRewrite = true;
          else throw new Error(`El archivo de bloques está dañado en la línea ${i + 1}`);
        }
      });
      if (fs.existsSync(p.mempool)) {
        try {
          mempoolData = JSON.parse(fs.readFileSync(p.mempool, 'utf8'));
        } catch {}
      }
    } else if (fs.existsSync(p.legacy)) {
      // Formato antiguo (un solo JSON): se migra al nuevo en el próximo guardado
      const data = JSON.parse(fs.readFileSync(p.legacy, 'utf8'));
      chainData = data.chain;
      mempoolData = data.mempool || [];
      needsRewrite = true;
    }
    if (!chainData) return bc;
    const chain = chainData.map((b) => Block.from(b));
    bc.state = Blockchain.computeState(chain); // nunca confiamos en el archivo sin validarlo
    bc.chain = chain;
    bc._persistFile = p.blocks;
    bc._persisted = needsRewrite ? null : chain.length;
    for (const tx of mempoolData) {
      try {
        bc.addTransaction(tx);
      } catch {}
    }
    return bc;
  }
}

module.exports = Blockchain;
