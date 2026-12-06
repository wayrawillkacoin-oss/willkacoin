// Prueba de trabajo con objetivo (target) de 256 bits, como Bitcoin.
// Un bloque es válido si su hash, leído como número, es <= target.
// Cuanto más pequeño el target, más difícil es encontrar un hash válido.
const cfg = require('./config');

const HEX64 = /^[0-9a-f]{64}$/;
const toBig = (hex) => BigInt('0x' + hex);
const toHex = (n) => n.toString(16).padStart(64, '0');
const MAX = toBig(cfg.MAX_TARGET);
const DIFF1 = toBig(cfg.DIFF1_TARGET);

function isValidTarget(target) {
  return typeof target === 'string' && HEX64.test(target) && toBig(target) > 0n && toBig(target) <= MAX;
}

// Ambos son hex de 64 caracteres en minúsculas: la comparación de texto equivale a la numérica (y es rápida).
function meetsTarget(hash, target) {
  return hash <= target;
}

// Dificultad legible: 1 = DIFF1_TARGET, 2 = el doble de difícil, etc.
function difficultyOf(target) {
  return Number((DIFF1 * 1_000_000n) / toBig(target)) / 1_000_000;
}

// Trabajo esperado para encontrar un bloque con este target (número de hashes)
function workOf(target) {
  return (1n << 256n) / (toBig(target) + 1n);
}

// LWMA (Linearly Weighted Moving Average, de zawy12), usado por muchas monedas modernas.
// Mira los últimos N bloques y da más peso a los más recientes, así la dificultad sigue
// a la potencia real de la red bloque a bloque, sin los saltos ni los retrasos de Bitcoin.
//   blocks: [{ timestamp, target }, ...] en orden, el último es el bloque anterior al que se va a minar
function lwma(blocks, targetTimeMs) {
  const n = blocks.length - 1; // número de tiempos de bloque medibles
  if (n < 1) return blocks[blocks.length - 1].target;
  const T = BigInt(targetTimeMs);
  let weighted = 0n;
  let sumTargets = 0n;
  for (let i = 1; i <= n; i++) {
    let solvetime = BigInt(blocks[i].timestamp - blocks[i - 1].timestamp);
    // Recorte de tiempos absurdos (relojes manipulados)
    if (solvetime > 6n * T) solvetime = 6n * T;
    if (solvetime < -6n * T) solvetime = -6n * T;
    weighted += BigInt(i) * solvetime;
    sumTargets += toBig(blocks[i].target);
  }
  const k = (BigInt(n) * BigInt(n + 1)) / 2n; // suma de pesos 1..n
  if (weighted < (k * T) / 10n) weighted = (k * T) / 10n; // como mucho ~10x más difícil por paso
  let next = ((sumTargets / BigInt(n)) * weighted) / (k * T);
  if (next > MAX) next = MAX;
  if (next < 1n) next = 1n;
  return toHex(next);
}

module.exports = { isValidTarget, meetsTarget, difficultyOf, workOf, lwma, toBig };
