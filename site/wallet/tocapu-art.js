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
    kind = 'Inti Génesis'; tier = 'Única'; palette = 'inti'; motif = 'inti';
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

// Tocapu #0 "Inti Génesis": pieza única con diseño propio, oro con degradados y movimiento.
// Los bloques del anillo siguen saliendo de la semilla (hash del bloque 1).
function genesisSVG(seedHex, size, t) {
  const s = seedBytes(seedHex, 0);
  const f = (n) => n.toFixed(2);
  const polar = (r, a) => [50 + Math.cos(a) * r, 50 + Math.sin(a) * r];
  // Rayos del Inti: 16, alternando largos y cortos
  let rays = '';
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8 - Math.PI / 2;
    const long = i % 2 === 0;
    const [tx, ty] = polar(long ? 27 : 21.5, a);
    const [lx, ly] = polar(13.5, a - (long ? 0.15 : 0.11));
    const [rx, ry] = polar(13.5, a + (long ? 0.15 : 0.11));
    rays += `<polygon points="${f(lx)},${f(ly)} ${f(tx)},${f(ty)} ${f(rx)},${f(ry)}" fill="url(#g0gold)"${long ? '' : ' opacity=".8"'}/>`;
  }
  // Anillo de 24 bloques tocapu (colores según la semilla), gira despacio
  let ring = '';
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    const [x, y] = polar(36.5, a);
    const big = (s[4 + (i % 16)] >> (i % 8)) & 1;
    const w = big ? 4.2 : 3;
    ring += `<rect x="${f(x - w / 2)}" y="${f(y - w / 2)}" width="${f(w)}" height="${f(w)}" rx=".6" transform="rotate(${f((a * 180) / Math.PI + 45)} ${f(x)} ${f(y)})" fill="${big ? 'url(#g0gold)' : '#ffe08a'}"${big ? '' : ' opacity=".75"'}/>`;
  }
  // Chakanas escalonadas en las esquinas
  const chakana = (cx, cy) =>
    `<g fill="url(#g0gold)"><rect x="${cx - 1.4}" y="${cy - 4.2}" width="2.8" height="8.4"/><rect x="${cx - 4.2}" y="${cy - 1.4}" width="8.4" height="2.8"/><rect x="${cx - 2.8}" y="${cy - 2.8}" width="5.6" height="5.6"/></g><rect x="${cx - 0.8}" y="${cy - 0.8}" width="1.6" height="1.6" fill="#1a0f03"/>`;
  // Cielo andino: estrellas que salen de la semilla, algunas titilan
  let stars = '';
  for (let i = 0; i < 22; i++) {
    const x = 11 + (s[(i * 2) % 32] / 255) * 78, y = 11 + (s[(i * 2 + 1) % 32] / 255) * 50;
    const r = 0.22 + (s[(i + 7) % 32] % 4) * 0.09;
    stars += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="#fff6d0" opacity=".7">` +
      (i % 3 === 0 ? `<animate attributeName="opacity" values=".15;.9;.15" dur="${2 + (i % 5) * 0.7}s" begin="${f((i % 7) * 0.4)}s" repeatCount="indefinite"/>` : '') + `</circle>`;
  }
  // Haces de luz que giran detrás del sol
  let beams = '';
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const [lx, ly] = polar(60, a - 0.1), [rx, ry] = polar(60, a + 0.1);
    beams += `<polygon points="50,50 ${f(lx)},${f(ly)} ${f(rx)},${f(ry)}" fill="url(#g0beam)"/>`;
  }
  // Destellos de cuatro puntas que titilan
  const spark = (x, y, r, d) =>
    `<path d="M${x} ${y - r} L${x + r * 0.22} ${y - r * 0.22} L${x + r} ${y} L${x + r * 0.22} ${y + r * 0.22} L${x} ${y + r} L${x - r * 0.22} ${y + r * 0.22} L${x - r} ${y} L${x - r * 0.22} ${y - r * 0.22} Z" fill="#fff6d0" opacity="0"><animate attributeName="opacity" values="0;1;0" dur="3s" begin="${d}s" repeatCount="indefinite"/></path>`;
  const orbit = 'M50 19 a31 31 0 1 1 0 62 a31 31 0 1 1 0 -62';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${t.name}, ${t.tier}">` +
    `<defs>` +
    `<radialGradient id="g0bg" cx="50%" cy="45%" r="70%"><stop offset="0" stop-color="#5a380b"/><stop offset=".5" stop-color="#1c1205"/><stop offset="1" stop-color="#060402"/></radialGradient>` +
    `<linearGradient id="g0gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3c2"/><stop offset=".35" stop-color="#ffd55a"/><stop offset=".7" stop-color="#e9a92b"/><stop offset="1" stop-color="#a8711a"/></linearGradient>` +
    `<radialGradient id="g0glow"><stop offset="0" stop-color="#ffe08a" stop-opacity=".8"/><stop offset=".6" stop-color="#f2c14e" stop-opacity=".2"/><stop offset="1" stop-color="#f2c14e" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="g0disc" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fffbe6"/><stop offset=".45" stop-color="#ffd55a"/><stop offset="1" stop-color="#b57a16"/></radialGradient>` +
    `<radialGradient id="g0beam" cx="50" cy="50" r="60" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ffe08a" stop-opacity=".32"/><stop offset="1" stop-color="#ffe08a" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="g0mtn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b260a"/><stop offset="1" stop-color="#0d0803"/></linearGradient>` +
    `<linearGradient id="g0sheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff6d0" stop-opacity="0"/><stop offset=".5" stop-color="#fff6d0" stop-opacity=".5"/><stop offset="1" stop-color="#fff6d0" stop-opacity="0"/></linearGradient>` +
    `<radialGradient id="g0comet"><stop offset="0" stop-color="#ffffff"/><stop offset=".35" stop-color="#ffe08a" stop-opacity=".8"/><stop offset="1" stop-color="#ffe08a" stop-opacity="0"/></radialGradient>` +
    `<clipPath id="g0clip"><rect width="100" height="100" rx="14"/></clipPath>` +
    `</defs>` +
    `<rect width="100" height="100" rx="14" fill="url(#g0bg)"/>` +
    `<g clip-path="url(#g0clip)">` +
    stars +
    `<g>${beams}<animateTransform attributeName="transform" type="rotate" from="360 50 50" to="0 50 50" dur="120s" repeatCount="indefinite"/></g>` +
    // Los Apus: cordillera al pie del sol, con nieve dorada en las cumbres
    `<path d="M0 100 L0 80 L12 70 L19 75 L31 61 L40 70 L50 57 L60 69 L69 62 L80 73 L88 67 L100 78 L100 100 Z" fill="url(#g0mtn)" opacity=".9"/>` +
    `<path d="M0 80 L12 70 L19 75 L31 61 L40 70 L50 57 L60 69 L69 62 L80 73 L88 67 L100 78" fill="none" stroke="#ffd55a" stroke-width=".6" opacity=".85"/>` +
    `<path d="M28.4 64 L31 61 L33.6 64 Z M47.2 60.4 L50 57 L52.8 60.4 Z M66.8 64.5 L69 62 L71.2 64.5 Z" fill="#fff3c2" opacity=".75"/>` +
    `</g>` +
    `<rect x="4.5" y="4.5" width="91" height="91" rx="11" fill="none" stroke="url(#g0gold)" stroke-width="2.2"/>` +
    // Luz que recorre el marco
    `<rect x="4.5" y="4.5" width="91" height="91" rx="11" fill="none" stroke="#fffbe6" stroke-width="1.2" stroke-linecap="round" pathLength="100" stroke-dasharray="6 94" opacity=".9"><animate attributeName="stroke-dashoffset" values="0;-100" dur="7s" repeatCount="indefinite"/></rect>` +
    `<rect x="9" y="9" width="82" height="82" rx="8" fill="none" stroke="#f2c14e" stroke-width=".5" stroke-dasharray="1.5 1.5" opacity=".7"/>` +
    chakana(16, 16) + chakana(84, 16) + chakana(16, 84) + chakana(84, 84) +
    `<circle cx="50" cy="50" r="34" fill="url(#g0glow)"><animate attributeName="r" values="31;36;31" dur="4s" repeatCount="indefinite"/></circle>` +
    `<g>${ring}<animateTransform attributeName="transform" type="rotate" from="0 50 50" to="360 50 50" dur="60s" repeatCount="indefinite"/></g>` +
    `<circle cx="50" cy="50" r="31" fill="none" stroke="#ffe08a" stroke-width=".5" stroke-dasharray="1 2.2" opacity=".8"><animateTransform attributeName="transform" type="rotate" from="360 50 50" to="0 50 50" dur="40s" repeatCount="indefinite"/></circle>` +
    // Cometa que orbita el Inti
    `<circle r="2.6" fill="url(#g0comet)"><animateMotion path="${orbit}" dur="9s" repeatCount="indefinite"/></circle>` +
    `<circle r="1.4" fill="url(#g0comet)" opacity=".6"><animateMotion path="${orbit}" dur="9s" begin="-.18s" repeatCount="indefinite"/></circle>` +
    `<circle r=".9" fill="url(#g0comet)" opacity=".35"><animateMotion path="${orbit}" dur="9s" begin="-.36s" repeatCount="indefinite"/></circle>` +
    `<g>${rays}<animateTransform attributeName="transform" type="rotate" from="0 50 50" to="360 50 50" dur="90s" repeatCount="indefinite"/></g>` +
    `<circle cx="50" cy="50" r="13.5" fill="url(#g0disc)" stroke="#fff3c2" stroke-width=".6"><animate attributeName="r" values="13.5;14.4;13.5" dur="4s" repeatCount="indefinite"/></circle>` +
    `<circle cx="50" cy="50" r="10.6" fill="none" stroke="#7a4e0c" stroke-width=".7"/>` +
    `<g fill="#2a1905"><rect x="48.4" y="43.2" width="3.2" height="13.6"/><rect x="43.2" y="48.4" width="13.6" height="3.2"/><rect x="45.6" y="45.6" width="8.8" height="8.8"/></g>` +
    `<circle cx="50" cy="50" r="2.2" fill="url(#g0gold)"><animate attributeName="fill-opacity" values="1;.5;1" dur="2s" repeatCount="indefinite"/></circle>` +
    spark(27, 24, 3.2, 0) + spark(75, 30, 2.4, 1.1) + spark(70, 76, 3, 2) + spark(25, 71, 2.2, 0.6) + spark(82, 52, 1.8, 1.6) + spark(18, 46, 1.6, 2.4) +
    // Reflejo que barre la pieza
    `<g clip-path="url(#g0clip)"><rect x="-60" y="-20" width="34" height="140" fill="url(#g0sheen)" transform="rotate(20 50 50)"><animate attributeName="x" values="-60;130;130" keyTimes="0;.4;1" dur="6s" repeatCount="indefinite"/></rect></g>` +
    `<text x="50" y="93.2" text-anchor="middle" font-family="Georgia, serif" font-size="4.2" letter-spacing="1.2" fill="#ffe08a" opacity=".95">GÉNESIS · #0</text>` +
    `</svg>`;
}

// Dibuja el Tocapu como SVG (cadena de texto). size = ancho/alto en píxeles.
export function tocapuSVG(rawId, seedHex, { size = 240, minerPieces = 110 } = {}) {
  const id = safeId(rawId);
  size = safeId(size) || 240;
  const t = tocapuTraits(id, seedHex, minerPieces);
  if (id === 0) return genesisSVG(seedHex, size, t);
  const P = PALETTES[t._p];
  const s = seedBytes(seedHex, id);
  // Nivel visual: Común 0 · Raro 1 · Épico 2 · Legendario 3 · Oro 3 (con brillo propio). #0 tiene su propio diseño.
  const lvl = { Común: 0, Raro: 1, Épico: 2, Legendario: 3, Oro: 3 }[t.tier] ?? 0;
  const isOro = t.tier === 'Oro';
  const u = `t${id}`; // prefijo único para los degradados de esta pieza
  const f1 = (n) => Number(n.toFixed(2));
  const cellFill = lvl >= 1 ? `url(#${u}c)` : null;
  let cells = '';
  const x0 = 14, step = 9, cell = 7.4;
  for (let r = 0; r < 8; r++) {
    const byte = s[4 + r], tint = s[12 + r], flick = s[20 + r];
    for (let c = 0; c < 4; c++) {
      const inCenter = (r === 3 || r === 4) && (c === 3);
      if (inCenter || !((byte >> c) & 1)) continue;
      const alt = (tint >> c) & 1;
      const color = isOro ? (alt ? `url(#${u}c)` : P.line) : alt ? P.b : cellFill || P.a;
      // En Épico o más, algunas celdas laten como hilos de oro al sol
      const anim = lvl >= 2 && ((flick >> c) & 3) === 3
        ? `<animate attributeName="opacity" values="1;.4;1" dur="${2.5 + (c % 3) * 0.8}s" begin="${((r + c) % 5) * 0.5}s" repeatCount="indefinite"/>`
        : '';
      for (const cc of [c, 7 - c]) {
        const x = x0 + cc * step, y = x0 + r * step;
        cells += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" rx="1.4" fill="${color}">${anim}</rect>`;
        // Puntada interior: cada celda parece tejida
        cells += `<rect x="${x + 2.7}" y="${y + 2.7}" width="2" height="2" rx=".3" fill="${P.plate}" opacity="${lvl >= 1 ? '.55' : '.4'}"/>`;
      }
    }
  }
  // Destellos (Raro 2, Épico 3, Legendario y Oro 4), en posiciones que dicta la semilla
  const spark = (x, y, r, d) =>
    `<path d="M${x} ${y - r} L${f1(x + r * 0.22)} ${f1(y - r * 0.22)} L${f1(x + r)} ${y} L${f1(x + r * 0.22)} ${f1(y + r * 0.22)} L${x} ${f1(y + r)} L${f1(x - r * 0.22)} ${f1(y + r * 0.22)} L${f1(x - r)} ${y} L${f1(x - r * 0.22)} ${f1(y - r * 0.22)} Z" fill="#fff6d0" opacity="0"><animate attributeName="opacity" values="0;1;0" dur="3.2s" begin="${d}s" repeatCount="indefinite"/></path>`;
  const spots = [[20, 22], [79, 26], [74, 79], [24, 76]];
  let sparks = '';
  for (let i = 0; i < [0, 2, 3, 4][lvl]; i++) {
    const [bx, by] = spots[(s[24] + i) % 4];
    sparks += spark(bx + (s[26 + i] % 5) - 2, by + (s[28 + i] % 5) - 2, lvl >= 3 ? 2.6 : 2, (i * 0.8 + (s[30] % 10) / 10).toFixed(1));
  }
  // Legendario: rayos de sol que giran detrás de la placa
  let sunRays = '';
  if (t.tier === 'Legendario') {
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      const p = (r, d) => `${f1(50 + Math.cos(a + d) * r)},${f1(50 + Math.sin(a + d) * r)}`;
      sunRays += `<polygon points="${p(19, -0.13)} ${p(31, 0)} ${p(19, 0.13)}" fill="url(#${u}f)" opacity=".75"/>`;
    }
    sunRays = `<g>${sunRays}<animateTransform attributeName="transform" type="rotate" from="0 50 50" to="360 50 50" dur="50s" repeatCount="indefinite"/></g>`;
  }
  // Épico: anillo de rombos que gira
  let diamonds = '';
  if (lvl === 2) {
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6, x = 50 + Math.cos(a) * 25.5, y = 50 + Math.sin(a) * 25.5;
      diamonds += `<rect x="${f1(x - 1.1)}" y="${f1(y - 1.1)}" width="2.2" height="2.2" transform="rotate(45 ${f1(x)} ${f1(y)})" fill="${P.motif}" opacity=".85"/>`;
    }
    diamonds = `<g>${diamonds}<animateTransform attributeName="transform" type="rotate" from="0 50 50" to="-360 50 50" dur="45s" repeatCount="indefinite"/></g>`;
  }
  // Luz que recorre el marco (Raro o más; más rápida cuanto más rara)
  const runner = lvl >= 1
    ? `<rect x="7" y="7" width="86" height="86" rx="10" fill="none" stroke="${P.motif}" stroke-width="1.1" stroke-linecap="round" pathLength="100" stroke-dasharray="${lvl >= 3 ? '7 43' : '5 95'}" opacity=".85"><animate attributeName="stroke-dashoffset" values="0;-100" dur="${[0, 10, 8, 7][lvl]}s" repeatCount="indefinite"/></rect>`
    : '';
  const corner = (cx, cy) =>
    `<g fill="url(#${u}f)"><rect x="${cx - 1}" y="${cy - 3}" width="2" height="6"/><rect x="${cx - 3}" y="${cy - 1}" width="6" height="2"/><rect x="${cx - 2}" y="${cy - 2}" width="4" height="4"/></g>`;
  const defs =
    `<defs>` +
    `<radialGradient id="${u}bg" cx="50%" cy="42%" r="75%"><stop offset="0" stop-color="${P.plate}"/><stop offset=".25" stop-color="${P.bg}"/><stop offset="1" stop-color="#050302"/></radialGradient>` +
    `<linearGradient id="${u}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${P.motif}"/><stop offset=".5" stop-color="${P.line}"/><stop offset="1" stop-color="${P.a}"/></linearGradient>` +
    `<linearGradient id="${u}c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${P.motif}"/><stop offset="1" stop-color="${P.a}"/></linearGradient>` +
    `<radialGradient id="${u}p" cx="45%" cy="38%" r="75%"><stop offset="0" stop-color="${P.bg}"/><stop offset="1" stop-color="${P.plate}"/></radialGradient>` +
    `<radialGradient id="${u}g"><stop offset="0" stop-color="${P.motif}" stop-opacity="${lvl >= 3 ? '.7' : '.45'}"/><stop offset="1" stop-color="${P.motif}" stop-opacity="0"/></radialGradient>` +
    `<pattern id="${u}w" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height=".45" fill="${P.line}" opacity="${lvl >= 1 ? '.09' : '.07'}"/></pattern>` +
    (isOro ? `<linearGradient id="${u}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff6d0" stop-opacity="0"/><stop offset=".5" stop-color="#fff6d0" stop-opacity=".55"/><stop offset="1" stop-color="#fff6d0" stop-opacity="0"/></linearGradient><clipPath id="${u}k"><rect width="100" height="100" rx="14"/></clipPath>` : '') +
    `</defs>`;
  const glow = lvl >= 1
    ? `<circle cx="50" cy="50" r="${lvl >= 3 ? 30 : 26}" fill="url(#${u}g)">${lvl >= 2 ? `<animate attributeName="opacity" values=".55;1;.55" dur="${lvl >= 3 ? 3 : 4}s" repeatCount="indefinite"/>` : ''}</circle>`
    : '';
  const ring = lvl >= 3
    ? `<circle cx="50" cy="50" r="24.5" fill="none" stroke="${P.motif}" stroke-width=".5" stroke-dasharray="1 2" opacity=".8"><animateTransform attributeName="transform" type="rotate" from="0 50 50" to="360 50 50" dur="40s" repeatCount="indefinite"/></circle>`
    : '';
  const shine = isOro
    ? `<g clip-path="url(#${u}k)"><rect x="-60" y="-10" width="40" height="120" fill="url(#${u}s)" transform="rotate(20 50 50)"><animate attributeName="x" values="-60;130;130" keyTimes="0;.45;1" dur="5s" repeatCount="indefinite"/></rect></g>`
    : '';
  const inner = lvl >= 2 ? `<rect x="10.5" y="10.5" width="79" height="79" rx="7.5" fill="none" stroke="${P.line}" stroke-width=".45" stroke-dasharray="1.4 1.4" opacity=".6"/>` : '';
  const corners = lvl >= 3 ? corner(10.8, 10.8) + corner(89.2, 10.8) + corner(10.8, 89.2) + corner(89.2, 89.2) : '';
  const label = `<text x="50" y="96.3" text-anchor="middle" font-family="Georgia, serif" font-size="3.1" letter-spacing=".9" fill="${P.motif}" opacity="${lvl >= 1 ? '.8' : '.5'}">${t.tier.toUpperCase()} · #${id}</text>`;
  // Textura de telar andino en el fondo
  const weave = `<rect width="100" height="100" rx="14" fill="url(#${u}w)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${t.name}, ${t.tier}">` +
    defs +
    `<rect width="100" height="100" rx="14" fill="url(#${u}bg)"/>` + weave +
    `<rect x="7" y="7" width="86" height="86" rx="10" fill="none" stroke="${lvl >= 1 ? `url(#${u}f)` : P.line}" stroke-width="${lvl >= 2 ? 1.9 : 1.6}"/>` +
    runner + inner + corners +
    cells + glow + sunRays + ring + diamonds +
    `<rect x="32" y="32" width="36" height="36" rx="7" fill="url(#${u}p)" stroke="${lvl >= 1 ? `url(#${u}f)` : P.line}" stroke-width="1.3"/>` +
    `<rect x="34.2" y="34.2" width="31.6" height="31.6" rx="5.4" fill="none" stroke="${P.line}" stroke-width=".35" opacity=".45"/>` +
    motifSVG(t._m, lvl >= 2 ? `url(#${u}f)` : P.motif, P.plate) +
    sparks + shine + label +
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
  { tier: 'Única', count: '1', note: '#0 Inti Génesis, animado, para quien minó el bloque 1' },
  { tier: 'Oro', count: '110', note: 'Un bloque de cada 100 en la era de lanzamiento' },
  { tier: 'Legendario', count: '≈ 1,2 %', note: 'De los 1.000 Guardianes' },
  { tier: 'Épico', count: '≈ 4,7 %', note: 'De los 1.000 Guardianes' },
  { tier: 'Raro', count: '≈ 17,6 %', note: 'De los 1.000 Guardianes' },
  { tier: 'Común', count: '≈ 76,5 %', note: 'De los 1.000 Guardianes' },
];
