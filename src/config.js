// Parámetros de la red WillkaCoin (WKA). "Willka" significa "sagrado" en quechua.
// Todas las cantidades se guardan como enteros en la unidad mínima (como los satoshis de Bitcoin):
// 1 WKA = 100.000.000 unidades.
//
// Hay tres redes independientes, como en Bitcoin. Se elige con la variable WKA_NETWORK o con --red:
//   main     la red real (por defecto)
//   test     red pública de pruebas: mismas reglas, monedas sin valor
//   regtest  red local para desarrollo: minado instantáneo y sin ajuste de dificultad
// Cada red tiene su propio génesis y su propio CHAIN_ID: una transacción firmada para una red
// no se puede reutilizar en otra (protección contra replay).

const UNIT = 100_000_000;
const DIFF1_TARGET = '0000ffff' + 'f'.repeat(56); // "dificultad 1" ≈ 65.536 hashes por bloque

const NETWORKS = {
  main: {
    CHAIN_ID: 'willka-main-1',
    INITIAL_TARGET: DIFF1_TARGET,
    MAX_TARGET: '000fffff' + 'f'.repeat(56), // lo más fácil permitido (dificultad 1/16)
    RETARGET: true,
    INITIAL_REWARD: 1 * UNIT,
    HALVING_INTERVAL: 9_950_000,
    LAUNCH_ERA_BLOCKS: 11_000,
    LAUNCH_ERA_REWARD: 100 * UNIT,
    // Tocapus Génesis: #0 al bloque 1, #1–#110 a cada bloque múltiplo de 100 de la era de lanzamiento,
    // y #111–#1.110 para las primeras 1.000 direcciones que los reclamen después del lanzamiento.
    TOCAPU_MINER_EVERY: 100,
    TOCAPU_MINER_PIECES: 110,
    TOCAPU_GUARDIANS: 1_000,
    TOCAPU_CLAIM_OPEN: 11_001,
    TOCAPU_REVEAL_DELAY: 10, // el arte de un Guardián se revela 10 bloques después (~10 min en la Era Andina)
    TOCAPU_MAX_CLAIMS_PER_BLOCK: 3, // nadie puede llevarse todos de golpe
    TOCAPU_BURN_STEP: 250, // cada 250 Guardianes reclamados, la quema sube 1 WKA
    // Era Andina (desde el bloque 11.044): minado más difícil, al estilo Bitcoin.
    // Un bloque por minuto, 5 WKA por bloque y halving cada 1.990.000 bloques (≈ 3,8 años).
    // La dificultad arranca en 512 y sube sola a medida que llegan mineros.
    V2_HEIGHT: 11_044,
    V2_BLOCK_TIME_MS: 60_000,
    V2_REWARD: 5 * UNIT,
    V2_HALVING_INTERVAL: 1_990_000,
    V2_START_DIFFICULTY: 512,
    GENESIS_TIMESTAMP: Date.UTC(2026, 10, 25, 0, 0, 0),
    GENESIS_MESSAGE: 'WillkaCoin mainnet - 25/Nov/2026 - Willka: lo sagrado se comparte, no se imprime',
    DEFAULT_PORT: 3001,
  },
  test: {
    CHAIN_ID: 'willka-test-1',
    INITIAL_TARGET: DIFF1_TARGET,
    MAX_TARGET: '000fffff' + 'f'.repeat(56),
    RETARGET: true,
    INITIAL_REWARD: 1 * UNIT,
    HALVING_INTERVAL: 9_950_000,
    LAUNCH_ERA_BLOCKS: 11_000,
    LAUNCH_ERA_REWARD: 100 * UNIT,
    // Tocapus Génesis: #0 al bloque 1, #1–#110 a cada bloque múltiplo de 100 de la era de lanzamiento,
    // y #111–#1.110 para las primeras 1.000 direcciones que los reclamen después del lanzamiento.
    TOCAPU_MINER_EVERY: 100,
    TOCAPU_MINER_PIECES: 110,
    TOCAPU_GUARDIANS: 1_000,
    TOCAPU_CLAIM_OPEN: 11_001,
    TOCAPU_REVEAL_DELAY: 10, // el arte de un Guardián se revela 10 bloques después (~10 min en la Era Andina)
    TOCAPU_MAX_CLAIMS_PER_BLOCK: 3, // nadie puede llevarse todos de golpe
    TOCAPU_BURN_STEP: 250, // cada 250 Guardianes reclamados, la quema sube 1 WKA
    // Era Andina (desde el bloque 11.044): minado más difícil, al estilo Bitcoin.
    // Un bloque por minuto, 5 WKA por bloque y halving cada 1.990.000 bloques (≈ 3,8 años).
    // La dificultad arranca en 512 y sube sola a medida que llegan mineros.
    V2_HEIGHT: 11_044,
    V2_BLOCK_TIME_MS: 60_000,
    V2_REWARD: 5 * UNIT,
    V2_HALVING_INTERVAL: 1_990_000,
    V2_START_DIFFICULTY: 512,
    GENESIS_TIMESTAMP: Date.UTC(2026, 10, 25, 0, 0, 0),
    GENESIS_MESSAGE: 'WillkaCoin testnet - monedas de prueba sin valor',
    DEFAULT_PORT: 13001,
  },
  regtest: {
    CHAIN_ID: 'willka-regtest',
    INITIAL_TARGET: '0fff' + 'f'.repeat(60), // ≈ 16 hashes: minado instantáneo
    MAX_TARGET: '0fff' + 'f'.repeat(60),
    RETARGET: false,
    INITIAL_REWARD: 50 * UNIT,
    HALVING_INTERVAL: 150,
    LAUNCH_ERA_BLOCKS: 0,
    LAUNCH_ERA_REWARD: 0,
    TOCAPU_MINER_EVERY: 5,
    TOCAPU_MINER_PIECES: 4,
    TOCAPU_GUARDIANS: 5,
    TOCAPU_CLAIM_OPEN: 21,
    TOCAPU_REVEAL_DELAY: 2,
    TOCAPU_MAX_CLAIMS_PER_BLOCK: 2,
    TOCAPU_BURN_STEP: 2,
    // Era Andina en regtest: se activa en el bloque 400 para poder probarla rápido
    V2_HEIGHT: 400,
    V2_BLOCK_TIME_MS: 60_000,
    V2_REWARD: 50 * UNIT,
    V2_HALVING_INTERVAL: 150,
    V2_START_DIFFICULTY: 1,
    GENESIS_TIMESTAMP: Date.UTC(2026, 10, 25, 0, 0, 0),
    GENESIS_MESSAGE: 'WillkaCoin regtest - desarrollo local',
    DEFAULT_PORT: 23001,
  },
};

const NETWORK = process.env.WKA_NETWORK || 'main';
if (!NETWORKS[NETWORK]) throw new Error(`Red desconocida "${NETWORK}". Usa: ${Object.keys(NETWORKS).join(', ')}`);

module.exports = {
  NAME: 'WillkaCoin',
  TICKER: 'WKA',
  ADDRESS_PREFIX: 'WKA',
  NETWORK,
  UNIT,
  DECIMALS: 8,

  // Emisión: escasa y predecible, como Bitcoin. Total: 21.000.000 WKA.
  //  1) Era de lanzamiento: los bloques 1–11.000 (~30,5 h) pagan 100 WKA → 1.100.000 WKA.
  //     Igual que con Bitcoin en 2009, quien mina desde el principio recibe más. Regla pública.
  //  2) Bloques 11.001–11.043: 1 WKA por bloque (reglas v1, 43 WKA).
  //  3) Era Andina, desde el bloque 11.044: un bloque por minuto, 5 WKA por bloque y halving
  //     cada 1.990.000 bloques (≈ 3,8 años, como Bitcoin). 1,99 M × 5 × (1 + ½ + ¼ + …) ≈ 19,9 M WKA.
  //     El tope de 21.000.000 se aplica siempre: la cola final se recorta para no pasarlo nunca.
  // No hay monedas en el bloque génesis (0 % preminado).
  MAX_SUPPLY: 21_000_000 * UNIT,

  // Prueba de trabajo SHA-256 con objetivo de 256 bits.
  // La dificultad se ajusta EN CADA BLOQUE con LWMA (media ponderada de los últimos bloques):
  // reacciona en minutos a cambios de potencia, en vez de cada ~2 semanas como Bitcoin.
  DIFF1_TARGET,
  TARGET_BLOCK_TIME_MS: 10_000, // v1: un bloque cada 10 s (hasta el bloque 11.043); desde la Era Andina, V2_BLOCK_TIME_MS
  LWMA_WINDOW: 60, // bloques que se miran para ajustar la dificultad

  // Reglas de tiempo
  MEDIAN_TIME_SPAN: 11, // un bloque debe ser posterior a la mediana de los 11 anteriores
  MAX_FUTURE_DRIFT_MS: 2 * 60 * 1000,

  // Finalidad: ningún nodo acepta reescribir más de 100 bloques (≈1 h 40 min en la Era Andina) de historia.
  // Protege contra ataques del 51 % que intenten deshacer pagos ya asentados.
  MAX_REORG_DEPTH: 100,
  FINALITY_CONFIRMATIONS: 100,

  // Antispam
  MIN_FEE: 1_000, // 0.00001 WKA por transacción
  MAX_TX_PER_BLOCK: 500,
  MAX_MEMPOOL: 5_000,
  MAX_MEMO_LENGTH: 80, // nota opcional en cada pago (p.ej. "Factura 123")

  // Tocapus Génesis: coleccionables nativos de edición limitada (ver blockchain.js)
  TOCAPU_CLAIM_BURN: 1 * UNIT, // quema base para reclamar un Guardián (sube por tramos: 1, 2, 3, 4 WKA)

  ...NETWORKS[NETWORK],
};
module.exports.TOCAPU_TOTAL = 1 + module.exports.TOCAPU_MINER_PIECES + module.exports.TOCAPU_GUARDIANS;
// Quema exigida para el próximo Guardián, según cuántos se han reclamado ya
module.exports.tocapuBurnFor = (claimed) => module.exports.TOCAPU_CLAIM_BURN * (1 + Math.floor(claimed / module.exports.TOCAPU_BURN_STEP));

// Tiempo objetivo por bloque a la altura `index` (v1: 10 s; Era Andina: 60 s)
module.exports.blockTimeAt = (index) => (index >= module.exports.V2_HEIGHT ? module.exports.V2_BLOCK_TIME_MS : module.exports.TARGET_BLOCK_TIME_MS);
