// Arte generativo de los Tocapus Génesis de WillkaCoin.
// Cada pieza se dibuja SOLO a partir de su número y de su semilla (un hash de la blockchain):
// el mismo Tocapu se ve idéntico en cualquier wallet o explorador, y nadie puede alterarlo.
// Funciona en el navegador y en Node (no usa dependencias).

const PALETTES = {
  inti:     { name: 'Inti dorado',      bg: '#1a1206', a: '#f2c14e', b: '#ffe08a', line: '#f2c14e', plate: '#2a1d06', motif: '#ffd55a' },
  oro:      { name: 'Oro del Inca',     bg: '#231706', a: '#e9b23b', b: '#9c6d1c', line: '#e9b23b', plate: '#160f04', motif: '#ffe08a' },
  sangre:   { name: 'Sangre de Inca',   bg: '#2a0b0b', a: '#d4372c', b: '#f2c14e', line: '#f2c14e', plate: '#170505', motif: '#f2c14e' },
  lapis:    { name: 'Lapislázuli',      bg: '#0b1a2a', a: '#2a7fb8', b: '#3fc1c9', line: '#3fc1c9', plate: '#071220', motif: '#e9f6ff' },
  tierra:   { name: 'Tierra de Recuay', bg: '#2a1a10', a: '#b5651d', b: '#e0a96d', line: '#e0a96d', plate: '#1b110a', motif: '#f3d9b1' },
  quinua:   { name: 'Quinua',           bg: '#1f1a12', a: '#c9a227', b: '#8a9a5b', line: '#c9a227', plate: '#14110b', motif: '#f1e3b0' },
  titicaca: { name: 'Lago Titicaca',    bg: '#0f1f22', a: '#2e8b8b', b: '#a7d7c5', line: '#a7d7c5', plate: '#0a1517', motif: '#e3f4ee' },
  muna:     { name: 'Muña',             bg: '#14201a', a: '#4f9a63', b: '#c8e6b0', line: '#c8e6b0', plate: '#0d1611', motif: '#eaf6e2' },
};
const COMMON = ['tierra', 'quinua', 'titicaca', 'muna'];
const MOTIFS = ['inti', 'chakana', 'w', 'condor'];
const MOTIF_NAMES = { inti: 'Inti', chakana: 'Chakana', w: 'W tocapu', condor: 'Cóndor' };

// Solo se aceptan números de pieza enteros y no negativos: nada que venga de un nodo puede inyectar HTML.
function safeId(id) {
  const n = Math.trunc(Number(id));
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

function seedBytes(seedHex, id) {
  let hex = typeof seedHex === 'string' && /^[0-9a-f]{64}$/.test(seedHex) ? seedHex : '';
  if (!hex) {
    // Respaldo determinista (solo para vistas previas sin semilla)
    let h = 2166136261 ^ id;
    for (let i = 0; i < 64; i++) { h = Math.imul(h ^ (h >>> 13), 16777619) >>> 0; hex += (h & 15).toString(16); }
  }
  return Array.from({ length: 32 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
}

// Rasgos de una pieza. minerPieces = cuántas piezas "Oro" tiene la red (110 en la red principal).
export function tocapuTraits(rawId, seedHex, minerPieces = 110) {
  const id = safeId(rawId);
  minerPieces = safeId(minerPieces);
  const s = seedBytes(seedHex, id);
  let kind, tier, palette, motif;
  if (id === 0) {
    kind = 'Inti'; tier = 'Única'; palette = 'inti'; motif = 'inti';
  } else if (id <= minerPieces) {
    kind = 'Oro'; tier = 'Oro'; palette = 'oro'; motif = MOTIFS[s[1] % 4];
  } else {
    kind = 'Guardián';
    const r = s[0];
    if (r < 3) { tier = 'Legendario'; palette = 'inti'; motif = s[1] % 2 ? 'inti' : 'chakana'; }        // ~1,2 %
    else if (r < 15) { tier = 'Épico'; palette = 'sangre'; motif = MOTIFS[s[1] % 4]; }                // ~4,7 %
    else if (r < 60) { tier = 'Raro'; palette = 'lapis'; motif = MOTIFS[s[1] % 4]; }                  // ~17,6 %
    else { tier = 'Común'; palette = COMMON[s[2] % 4]; motif = MOTIFS[s[1] % 4]; }                    // ~76,5 %
  }
  return { id, name: `Tocapu #${id} · ${kind}`, kind, tier, palette: PALETTES[palette].name, motif: MOTIF_NAMES[motif], _p: palette, _m: motif };
}

function motifSVG(m, c, plate) {
  const g = (inner) => `<g fill="${c}">${inner}</g>`;
  if (m === 'inti') {
    let rays = '';
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const x1 = 50 + Math.cos(a) * 9, y1 = 50 + Math.sin(a) * 9, x2 = 50 + Math.cos(a) * 15, y2 = 50 + Math.sin(a) * 15;
      rays += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/>`;
    }
    return `${rays}<circle cx="50" cy="50" r="7.2" fill="${c}"/><circle cx="50" cy="50" r="3" fill="${plate}"/>`;
  }
  if (m === 'chakana') {
    return g(`<rect x="46" y="35" width="8" height="30"/><rect x="35" y="46" width="30" height="8"/><rect x="41" y="39.5" width="18" height="21"/><rect x="39.5" y="41" width="21" height="18"/>`) +
      `<circle cx="50" cy="50" r="4" fill="${plate}"/>`;
  }
  if (m === 'w') {
    const cells = [[0,0],[3,0],[6,0],[0,1],[3,1],[6,1],[0,2],[2,2],[4,2],[6,2],[0,3],[1,3],[5,3],[6,3],[1,4],[5,4]];
    return g(cells.map(([x, y]) => `<rect x="${(36.3 + x * 4).toFixed(1)}" y="${(40.3 + y * 4).toFixed(1)}" width="3.4" height="3.4" rx=".5"/>`).join(''));
  }
  // cóndor: alas abiertas escalonadas
  return g(`<path d="M50 47 L44 44.5 L38 43 L34.5 46 L39 48 L35.5 51 L42 51.5 L46.5 50.5 L48 58 L52 58 L53.5 50.5 L58 51.5 L64.5 51 L61 48 L65.5 46 L62 43 L56 44.5 Z"/><circle cx="50" cy="43.6" r="2.7"/>`) +
    `<rect x="47.3" y="46.6" width="5.4" height="1.4" rx=".7" fill="${plate}"/>`;
}

// Dibuja el Tocapu como SVG (cadena de texto). size = ancho/alto en píxeles.
export function tocapuSVG(rawId, seedHex, { size = 240, minerPieces = 110 } = {}) {
  const id = safeId(rawId);
  size = safeId(size) || 240;
  const t = tocapuTraits(id, seedHex, minerPieces);
  const P = PALETTES[t._p];
  const s = seedBytes(seedHex, id);
  let cells = '';
  const x0 = 14, step = 9, cell = 7.4;
  for (let r = 0; r < 8; r++) {
    const byte = s[4 + r], tint = s[12 + r];
    for (let c = 0; c < 4; c++) {
      const inCenter = (r === 3 || r === 4) && (c === 3);
      if (inCenter || !((byte >> c) & 1)) continue;
      const color = (tint >> c) & 1 ? P.b : P.a;
      for (const cc of [c, 7 - c]) cells += `<rect x="${x0 + cc * step}" y="${x0 + r * step}" width="${cell}" height="${cell}" rx="1.2" fill="${color}"/>`;
    }
  }
  const special = id === 0 ? `<circle cx="50" cy="50" r="46" fill="none" stroke="${P.b}" stroke-width=".8" stroke-dasharray="2 2"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${t.name}, ${t.tier}">` +
    `<rect width="100" height="100" rx="14" fill="${P.bg}"/>` +
    `<rect x="7" y="7" width="86" height="86" rx="10" fill="none" stroke="${P.line}" stroke-width="1.6"/>${special}` +
    cells +
    `<rect x="32" y="32" width="36" height="36" rx="7" fill="${P.plate}" stroke="${P.line}" stroke-width="1.2"/>` +
    motifSVG(t._m, P.motif, P.plate) +
    `</svg>`;
}

// Pieza recién reclamada cuyo arte aún no se revela (se decide con un bloque futuro)
export function mysterySVG(rawId, { size = 240 } = {}) {
  const id = safeId(rawId);
  size = safeId(size) || 240;
  let dots = '';
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if ((r + c) % 2 === 0) dots += `<rect x="${14 + c * 9}" y="${14 + r * 9}" width="7.4" height="7.4" rx="1.2" fill="#3a2d16"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="Tocapu ${id} por revelar">` +
    `<rect width="100" height="100" rx="14" fill="#140f07"/><rect x="7" y="7" width="86" height="86" rx="10" fill="none" stroke="#f2c14e" stroke-width="1.6" stroke-dasharray="3 3"/>` +
    dots + `<rect x="32" y="32" width="36" height="36" rx="7" fill="#1e1609" stroke="#f2c14e" stroke-width="1.2"/>` +
    `<text x="50" y="59" text-anchor="middle" font-family="Georgia, serif" font-size="24" font-weight="700" fill="#f2c14e">?</text></svg>`;
}

export const TIERS = [
  { tier: 'Única', count: '1', note: '#0 Inti, para quien minó el bloque 1' },
  { tier: 'Oro', count: '110', note: 'Un bloque de cada 100 en la era de lanzamiento' },
  { tier: 'Legendario', count: '≈ 1,2 %', note: 'De los 1.000 Guardianes' },
  { tier: 'Épico', count: '≈ 4,7 %', note: 'De los 1.000 Guardianes' },
  { tier: 'Raro', count: '≈ 17,6 %', note: 'De los 1.000 Guardianes' },
  { tier: 'Común', count: '≈ 76,5 %', note: 'De los 1.000 Guardianes' },
];
