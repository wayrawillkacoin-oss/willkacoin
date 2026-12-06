// Conversión entre texto ("1.5") y unidades enteras (150000000 unidades), sin errores de coma flotante.
const { UNIT, DECIMALS, TICKER } = require('./config');

function toUnits(value) {
  const s = String(value).trim();
  const re = new RegExp(`^\\d+(\\.\\d{1,${DECIMALS}})?$`);
  if (!re.test(s)) throw new Error(`Cantidad inválida: "${value}" (máximo ${DECIMALS} decimales)`);
  const [int, frac = ''] = s.split('.');
  const n = Number(int) * UNIT + Number(frac.padEnd(DECIMALS, '0'));
  if (!Number.isSafeInteger(n)) throw new Error(`Cantidad demasiado grande: "${value}"`);
  return n;
}

function formatUnits(n, withTicker = true) {
  const neg = n < 0;
  const abs = Math.abs(n);
  const int = Math.floor(abs / UNIT);
  const frac = String(abs % UNIT).padStart(DECIMALS, '0').replace(/0+$/, '');
  return (neg ? '-' : '') + int + (frac ? '.' + frac : '') + (withTicker ? ' ' + TICKER : '');
}

module.exports = { toUnits, formatUnits };
