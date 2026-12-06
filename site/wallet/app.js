// WillkaWallet: wallet web de WillkaCoin.
// La clave privada vive cifrada en este dispositivo (localStorage) y solo se descifra en memoria
// mientras la wallet está desbloqueada. Al nodo solo se envían transacciones ya firmadas.
import * as core from '/wallet/wka-core.js';
import { tocapuSVG, tocapuTraits, mysterySVG } from '/wallet/tocapu-art.js';

const STORE = 'wka.wallet.v1';
const NODE_KEY = 'wka.node';
const DEFAULT_NODE = 'https://node.willkacoin.com';
const AUTOLOCK_MS = 5 * 60 * 1000;
const FINAL = 100;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const short = (a) => (a ? a.slice(0, 9) + '…' + a.slice(-6) : '');

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

const state = {
  saved: store.get(STORE), // { vault, address, publicKey }
  node: store.get(NODE_KEY) || DEFAULT_NODE,
  priv: null, // solo en memoria
  pendingPriv: null, // durante la creación / importación
  info: null,
  account: null,
  fee: 10_000,
  draft: null,
  lockTimer: null,
  pay: null, // solicitud de pago recibida por URL
};

// ---------- interfaz básica ----------
function show(view) {
  document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== 'v-' + view));
  closeSheets();
  window.scrollTo(0, 0);
}
function openSheet(name) {
  document.querySelectorAll('.sheet').forEach((s) => (s.hidden = s.id !== 's-' + name));
  $('scrim').hidden = false;
  if (name === 'receive') renderReceive();
  if (name === 'settings') { $('node-url').value = state.node; $('settings-secret').hidden = true; }
}
function closeSheets() {
  document.querySelectorAll('.sheet').forEach((s) => (s.hidden = true));
  $('scrim').hidden = true;
  stopCamera();
}
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}
async function copy(text, msg = 'Copiado') {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('No se pudo copiar'); }
}

// ---------- red ----------
async function api(path, body) {
  const res = await fetch(state.node.replace(/\/$/, '') + path, body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
    : { signal: AbortSignal.timeout(8000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

async function refreshNetwork() {
  const net = $('net');
  try {
    state.info = await api('/info');
    net.className = 'net on';
    net.querySelector('b').textContent = state.info.network === 'main' ? 'Red principal' : `Red ${state.info.network}`;
  } catch {
    state.info = null;
    net.className = 'net off';
    net.querySelector('b').textContent = 'Red en preparación';
  }
}

async function refreshAccount() {
  if (!state.saved) return;
  try {
    state.account = await api('/address/' + state.saved.address);
  } catch {
    state.account = null;
  }
  renderHome();
}

// ---------- pantalla principal ----------
function renderHome() {
  const acc = state.account;
  $('bal').textContent = acc ? core.formatWKA(acc.available, 4) : '—';
  const pend = acc ? acc.balance - acc.available : 0;
  $('pending').hidden = !(acc && pend > 0);
  if (acc && pend > 0) $('pending').textContent = `${core.formatWKA(pend)} WKA saliendo (pendiente)`;
  $('card-addr').textContent = short(state.saved.address);
  renderCollection();
  const list = $('activity');
  if (!acc) {
    list.innerHTML = `<div class="empty">${state.info ? 'Cargando…' : 'La red principal se lanza muy pronto.<br>Ya puedes recibir WKA en tu dirección.'}</div>`;
    return;
  }
  if (!acc.transactions.length) {
    list.innerHTML = '<div class="empty">Aún no tienes movimientos.<br>Toca <b>Recibir</b> para mostrar tu código QR.</div>';
    return;
  }
  const me = state.saved.address;
  list.innerHTML = acc.transactions.slice(0, 50).map((t) => {
    if (t.type === 'claim' || t.type === 'nft') return tocapuRow(t, me);
    const kind = t.type === 'coinbase' ? 'mint' : t.to === me ? 'in' : 'out';
    const who = kind === 'mint' ? 'Recompensa de minado' : kind === 'in' ? 'De ' + short(t.from) : 'Para ' + short(t.to);
    const st = t.block == null ? '<span class="st">Pendiente</span>' : t.confirmations >= FINAL ? '<span class="st final">Final ✓</span>' : `<span class="st">${t.confirmations} conf.</span>`;
    const when = t.timestamp ? new Date(t.timestamp).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    const sign = kind === 'out' ? '−' : '+';
    const amt = kind === 'out' ? t.amount + t.fee : t.amount;
    return `<div class="tx ${kind}"><div class="ic">${kind === 'out' ? '↑' : kind === 'in' ? '↓' : '⛏'}</div>
      <div><div class="t1">${esc(t.memo || who)}</div><div class="t2">${esc(t.memo ? who + ' · ' : '')}${when}</div></div>
      <div class="amt">${sign}${core.formatWKA(amt, 4)}${st}</div></div>`;
  }).join('');
}

// ---------- Tocapus Génesis ----------
const minerPieces = () => state.info?.tocapuMinerPieces ?? 110;

function statusOf(t) {
  return t.block == null ? '<span class="st">Pendiente</span>' : t.confirmations >= FINAL ? '<span class="st final">Final ✓</span>' : `<span class="st">${t.confirmations} conf.</span>`;
}

function tocapuRow(t, me) {
  const when = t.timestamp ? new Date(t.timestamp).toLocaleString('es-PE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  if (t.type === 'claim') {
    return `<div class="tx mint"><div class="ic">🪢</div><div><div class="t1">Reclamo de Tocapu Guardián</div><div class="t2">Quema de WKA · ${when}</div></div>
      <div class="amt">−${core.formatWKA(t.amount + t.fee, 4)}${statusOf(t)}</div></div>`;
  }
  const out = t.from === me;
  return `<div class="tx ${out ? 'out' : 'in'}"><div class="ic">🪢</div><div><div class="t1">Tocapu #${t.asset} ${out ? 'enviado' : 'recibido'}</div>
    <div class="t2">${out ? 'Para ' + short(t.to) : 'De ' + short(t.from)} · ${when}</div></div>
    <div class="amt">${out ? '−' + core.formatWKA(t.fee, 4) : '#' + t.asset}${statusOf(t)}</div></div>`;
}

function renderCollection() {
  const acc = state.account;
  const box = $('collection');
  // Solo piezas con número entero válido (no se confía a ciegas en lo que envía el nodo)
  const pieces = (acc?.tocapus || []).filter((t) => Number.isSafeInteger(t.id) && t.id >= 0);
  $('coll-count').textContent = pieces.length ? `· ${pieces.length}` : '';
  box.innerHTML = pieces.length
    ? pieces.map((t) => {
        if (!t.seed) return `<button class="tcard" data-tocapu="${t.id}">${mysterySVG(t.id, { size: 120 })}<b>#${t.id}</b><span>Revelándose…</span></button>`;
        const tr = tocapuTraits(t.id, t.seed, minerPieces());
        return `<button class="tcard ${tr.tier.toLowerCase()}" data-tocapu="${t.id}">${tocapuSVG(t.id, t.seed, { size: 120, minerPieces: minerPieces() })}<b>#${t.id}</b><span>${esc(tr.tier)}</span></button>`;
      }).join('')
    : `<div class="empty" style="grid-column: 1 / -1">Aún no tienes Tocapus.<br>Solo existirán ${(state.info?.tocapus?.total ?? 1111).toLocaleString('es-PE')} en toda la historia.</div>`;
  // ¿Puede reclamar un Guardián?
  const tc = state.info?.tocapus;
  const open = tc && state.info.height + 1 >= tc.claimOpensAt && tc.guardiansLeft > 0;
  const canPay = acc && acc.available >= (tc?.claimBurn ?? 0) + state.fee;
  // Un reclamo ya enviado (aún sin bloque) también cuenta: no se ofrece reclamar otra vez
  const claimPending = acc && (acc.transactions || []).some((t) => t.type === 'claim' && t.from === acc.address && t.block === null);
  $('claim-box').hidden = !(open && acc && !acc.claimedTocapu && !claimPending);
  if (!$('claim-box').hidden) {
    $('claim-text').textContent = canPay
      ? `Quedan ${tc.guardiansLeft} de ${(tc.total - 1 - minerPieces()).toLocaleString('es-PE')}. Reclamarlo quema ${core.formatWKA(tc.claimBurn)} WKA.`
      : `Quedan ${tc.guardiansLeft} de ${(tc.total - 1 - minerPieces()).toLocaleString('es-PE')}. Necesitas ${core.formatWKA(tc.claimBurn)} WKA + comisión para reclamarlo.`;
    $('claim-btn').disabled = !canPay;
  }
}

async function claimTocapu() {
  const tc = state.info?.tocapus;
  if (!tc || !state.priv) return;
  if (!confirm(`Vas a quemar ${core.formatWKA(tc.claimBurn)} WKA para siempre a cambio de un Tocapu Guardián. ¿Continuar?`)) return;
  const btn = $('claim-btn');
  btn.disabled = true;
  try {
    const { nextNonce } = await api('/balance/' + state.saved.address);
    const tx = await core.signTocapuClaim({ priv: state.priv, from: state.saved.address, publicKey: state.saved.publicKey, fee: state.fee, nonce: nextNonce, burn: tc.claimBurn, chainId: state.info.chainId });
    await api('/transactions', tx);
    toast('¡Reclamo enviado! Tu Tocapu aparecerá en el próximo bloque (~1 min) 🪢');
    setTimeout(refreshAccount, 1200);
  } catch (e) {
    toast(e.message);
    btn.disabled = false;
  }
}

let openTocapu = null;
function showTocapu(id) {
  const t = (state.account?.tocapus || []).find((x) => x.id === id);
  if (!t) return;
  openTocapu = t;
  const hidden = !t.seed;
  const tr = tocapuTraits(t.id, t.seed, minerPieces());
  $('tp-art').innerHTML = hidden ? mysterySVG(t.id, { size: 260 }) : tocapuSVG(t.id, t.seed, { size: 260, minerPieces: minerPieces() });
  $('tp-name').textContent = hidden ? `Tocapu #${t.id} · Guardián` : tr.name;
  $('tp-tier').innerHTML = `<i>${hidden ? 'Por revelar' : esc(tr.tier)}</i>`;
  $('tp-pal').textContent = hidden ? `Se revela en el bloque ${Number(t.revealAt) || '—'}` : tr.palette;
  $('tp-motif').textContent = hidden ? '¿Común, Raro, Épico… o Legendario?' : tr.motif;
  $('tp-origin').textContent = t.kind === 'guardian' ? `Reclamado en el bloque ${t.block}` : `Minado en el bloque ${t.block}`;
  $('tp-edition').textContent = `Tocapus Génesis · 1 de ${(state.info?.tocapus?.total ?? 1111).toLocaleString('es-PE')}`;
  $('tp-to').value = '';
  $('tp-err').textContent = '';
  openSheet('tocapu');
}

async function sendTocapu() {
  const t = openTocapu;
  const err = $('tp-err');
  err.textContent = '';
  try {
    const to = $('tp-to').value.trim();
    const parsed = core.parsePaymentUri(to);
    const address = parsed ? parsed.address : to;
    if (!(await core.isValidAddress(address))) throw new Error('La dirección no es válida.');
    if (!confirm(`¿Enviar el Tocapu #${t.id} a ${short(address)}? No se puede deshacer.`)) return;
    const { nextNonce } = await api('/balance/' + state.saved.address);
    const tx = await core.signTocapuTransfer({ priv: state.priv, from: state.saved.address, publicKey: state.saved.publicKey, to: address, id: t.id, fee: state.fee, nonce: nextNonce, chainId: state.info.chainId });
    await api('/transactions', tx);
    closeSheets();
    toast(`Tocapu #${t.id} enviado 🪢`);
    setTimeout(refreshAccount, 1200);
  } catch (e) {
    err.textContent = e.message;
  }
}

// ---------- crear / importar ----------
function startCreate() {
  state.pendingPriv = core.newPrivateKey();
  $('secret').textContent = core.toHex(state.pendingPriv).match(/.{1,8}/g).join(' ');
  $('veil').hidden = false;
  $('saved').checked = false;
  $('to-password').disabled = true;
  show('create');
}

async function finishSetup() {
  const p1 = $('pw1').value;
  const p2 = $('pw2').value;
  const err = $('pw-err');
  err.textContent = '';
  if (p1.length < 8) return (err.textContent = 'Usa al menos 8 caracteres.');
  if (p1 !== p2) return (err.textContent = 'Las contraseñas no coinciden.');
  $('pw-go').disabled = true;
  $('pw-go').textContent = 'Cifrando…';
  try {
    const priv = state.pendingPriv;
    const publicKey = core.publicKeySpkiHex(priv);
    const address = await core.addressFromSpkiHex(publicKey);
    const vault = await core.encryptVault(priv, p1);
    state.saved = { vault, address, publicKey };
    if (!store.set(STORE, state.saved)) throw new Error('Este navegador no permite guardar datos (¿modo privado?)');
    state.priv = priv;
    state.pendingPriv = null;
    $('pw1').value = $('pw2').value = '';
    enterHome();
    toast('¡Wallet lista! 🎉');
  } catch (e) {
    err.textContent = e.message;
  } finally {
    $('pw-go').disabled = false;
    $('pw-go').textContent = 'Crear wallet';
  }
}

function strength(p) {
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p)) s++;
  return s;
}

// ---------- bloqueo ----------
async function unlock() {
  const err = $('unlock-err');
  err.textContent = '';
  $('unlock-go').disabled = true;
  $('unlock-go').textContent = 'Desbloqueando…';
  try {
    state.priv = await core.decryptVault(state.saved.vault, $('unlock-pw').value);
    $('unlock-pw').value = '';
    enterHome();
  } catch (e) {
    err.textContent = e.message;
  } finally {
    $('unlock-go').disabled = false;
    $('unlock-go').textContent = 'Desbloquear';
  }
}

function lock() {
  state.priv = null;
  state.draft = null;
  showUnlock();
}

function showUnlock() {
  $('unlock-addr').textContent = short(state.saved.address);
  show('unlock');
  setTimeout(() => $('unlock-pw').focus(), 50);
}

function bumpLock() {
  clearTimeout(state.lockTimer);
  if (state.priv) state.lockTimer = setTimeout(() => { lock(); toast('Wallet bloqueada por inactividad'); }, AUTOLOCK_MS);
}

function enterHome() {
  show('home');
  renderHome();
  refreshAccount();
  bumpLock();
  if (state.pay) {
    fillSend(state.pay);
    state.pay = null;
  }
}

// ---------- enviar ----------
function fillSend({ address, amount, memo }) {
  $('to').value = address || '';
  $('amount').value = amount || '';
  $('memo').value = memo || '';
  openSheet('send');
  updateAvail();
}

function updateAvail() {
  const a = state.account;
  $('avail').textContent = a ? `Disponible: ${core.formatWKA(a.available)} WKA` : '';
}

async function review() {
  const err = $('send-err');
  err.textContent = '';
  try {
    if (!state.info) throw new Error('La red principal aún no está en línea. Podrás enviar pagos en cuanto se lance.');
    const to = $('to').value.trim();
    const parsed = core.parsePaymentUri(to);
    const address = parsed ? parsed.address : to;
    if (!(await core.isValidAddress(address))) throw new Error('La dirección no es válida. Revisa que esté completa.');
    if (address === state.saved.address) throw new Error('No puedes enviarte WKA a ti mismo.');
    const amount = core.toUnits($('amount').value);
    const memo = $('memo').value.trim();
    const fee = state.fee;
    const available = state.account ? state.account.available : 0;
    if (amount + fee > available) throw new Error(`Saldo insuficiente. Disponible: ${core.formatWKA(available)} WKA (incluida la comisión).`);
    state.draft = { to: address, amount, memo, fee };
    $('r-amount').textContent = core.formatWKA(amount);
    $('r-to').textContent = address;
    $('r-fee').textContent = core.formatWKA(fee) + ' WKA';
    $('r-memo').textContent = memo || '—';
    $('r-total').textContent = core.formatWKA(amount + fee) + ' WKA';
    $('r-err').textContent = '';
    openSheet('review');
  } catch (e) {
    err.textContent = e.message;
  }
}

async function confirmSend() {
  const d = state.draft;
  if (!d || !state.priv) return;
  const btn = $('confirm');
  btn.disabled = true;
  btn.textContent = 'Firmando y enviando…';
  try {
    const { nextNonce } = await api('/balance/' + state.saved.address);
    const tx = await core.signTransaction({
      priv: state.priv, from: state.saved.address, publicKey: state.saved.publicKey,
      to: d.to, amount: d.amount, fee: d.fee, nonce: nextNonce, memo: d.memo, chainId: state.info.chainId,
    });
    const sent = await api('/transactions', tx);
    state.draft = null;
    ['to', 'amount', 'memo'].forEach((id) => ($(id).value = ''));
    $('done-text').textContent = `${core.formatWKA(d.amount)} WKA enviados a ${short(d.to)}. Se confirmará en el próximo bloque (~1 min).`;
    $('done-link').href = `${state.node.replace(/\/$/, '')}/?q=${sent.id}`;
    openSheet('done');
    if (navigator.vibrate) navigator.vibrate(30);
    setTimeout(refreshAccount, 800);
  } catch (e) {
    $('r-err').textContent = e.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Enviar ahora';
  }
}

// ---------- recibir: QR con logo ----------
function qrSvg(text) {
  const qr = window.qrcode(0, 'H');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const m = 2; // margen
  const size = n + m * 2;
  const finder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const hole = Math.ceil(n * 0.22); // espacio central para el logo
  const h0 = Math.floor((n - hole) / 2);
  let dots = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c) || finder(r, c)) continue;
      if (r >= h0 && r < h0 + hole && c >= h0 && c < h0 + hole) continue;
      dots += `<rect x="${c + m + 0.08}" y="${r + m + 0.08}" width=".84" height=".84" rx=".3"/>`;
    }
  }
  const eye = (x, y) => `<rect x="${x + 0.5}" y="${y + 0.5}" width="6" height="6" rx="1.8" fill="none" stroke="#2a1d06" stroke-width="1"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx=".9" fill="#a8701c"/>`;
  const L = h0 + m;
  return `<svg viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Código QR de cobro">
    <g fill="#2a1d06">${dots}</g>${eye(m, m)}${eye(m + n - 7, m)}${eye(m, m + n - 7)}
    <rect x="${L - 0.3}" y="${L - 0.3}" width="${hole + 0.6}" height="${hole + 0.6}" rx="1.5" fill="#fff8e6"/>
    <image href="/img/willkacoin-icon-192.png?v=7" x="${L + 0.2}" y="${L + 0.2}" width="${hole - 0.4}" height="${hole - 0.4}"/></svg>`;
}

function currentRequestUri() {
  const amt = $('req-amount').value.trim().replace(',', '.');
  const memo = $('req-memo').value.trim();
  let validAmt = '';
  try { if (amt) { core.toUnits(amt); validAmt = amt; } } catch {}
  return core.paymentUri(state.saved.address, validAmt, memo);
}

function renderReceive() {
  $('qr').innerHTML = qrSvg(currentRequestUri());
  $('recv-addr').textContent = state.saved.address;
  $('share').hidden = !navigator.share;
}

// ---------- escáner QR (cámara) ----------
let camStream = null;
let scanLoop = null;
const canScan = 'BarcodeDetector' in window;

async function startScan() {
  openSheet('scan');
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes('qr_code')) throw new Error();
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    const video = $('cam');
    video.srcObject = camStream;
    await video.play();
    scanLoop = setInterval(async () => {
      try {
        const codes = await detector.detect(video);
        const hit = codes.map((c) => core.parsePaymentUri(c.rawValue)).find(Boolean);
        if (hit) {
          stopCamera();
          if (navigator.vibrate) navigator.vibrate(40);
          fillSend(hit);
        }
      } catch {}
    }, 300);
  } catch {
    closeSheets();
    toast('No se pudo usar la cámara');
  }
}

function stopCamera() {
  clearInterval(scanLoop);
  scanLoop = null;
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
  camStream = null;
}

// ---------- eventos ----------
function bind() {
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) return go.dataset.go === 'create' ? startCreate() : show(go.dataset.go);
    const sh = e.target.closest('[data-sheet]');
    if (sh) return openSheet(sh.dataset.sheet);
    if (e.target.closest('[data-close]') || e.target.id === 'scrim') closeSheets();
  });
  ['click', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, bumpLock, { passive: true }));

  // Crear
  $('reveal').onclick = () => ($('veil').hidden = true);
  $('copy-secret').onclick = () => copy(core.toHex(state.pendingPriv), 'Clave copiada: pégala en un lugar seguro');
  $('download-secret').onclick = async () => {
    const hex = core.toHex(state.pendingPriv);
    const address = await core.addressFromSpkiHex(core.publicKeySpkiHex(state.pendingPriv));
    const text = `WILLKACOIN — RESPALDO DE WALLET\n\nDirección: ${address}\nClave privada: ${hex}\n\nQuien tenga esta clave controla tus WKA. Guárdala sin conexión y no la compartas.\nPara recuperarla: willkacoin.com/wallet → "Ya tengo una wallet".\n`;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: 'willkacoin-respaldo.txt' });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $('saved').onchange = (e) => ($('to-password').disabled = !e.target.checked);
  $('to-password').onclick = () => show('password');
  $('pw-back').onclick = () => show(state.pendingPriv && $('secret').textContent ? 'create' : 'welcome');
  $('pw1').oninput = (e) => {
    const s = strength(e.target.value);
    const m = $('meter');
    m.style.width = `${(s / 5) * 100}%`;
    m.style.background = s <= 1 ? 'var(--bad)' : s <= 3 ? 'var(--gold)' : 'var(--ok)';
  };
  $('pw-go').onclick = finishSetup;
  $('pw2').onkeydown = (e) => e.key === 'Enter' && finishSetup();

  // Importar
  $('import-go').onclick = () => {
    try {
      state.pendingPriv = core.parsePrivateKey($('import-key').value);
      $('import-key').value = '';
      $('import-err').textContent = '';
      $('secret').textContent = '';
      show('password');
    } catch (e) {
      $('import-err').textContent = e.message;
    }
  };

  // Desbloquear
  $('unlock-go').onclick = unlock;
  $('unlock-pw').onkeydown = (e) => e.key === 'Enter' && unlock();
  $('forget').onclick = () => {
    if (confirm('¿Quitar esta wallet del dispositivo? Solo podrás recuperarla con tu clave secreta.')) wipe();
  };

  // Inicio
  $('card-addr').onclick = () => copy(state.saved.address, 'Dirección copiada');
  $('scan-btn').hidden = !canScan;
  $('scan-to').hidden = !canScan;
  $('scan-btn').onclick = startScan;
  $('scan-to').onclick = startScan;

  // Enviar
  $('paste').onclick = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const p = core.parsePaymentUri(text);
      if (p) fillSend(p); else $('to').value = text.trim();
    } catch { toast('Pega la dirección manualmente'); }
  };
  $('max').onclick = () => {
    const a = state.account;
    if (a && a.available > state.fee) $('amount').value = String((a.available - state.fee) / 1e8);
  };
  $('fee').onclick = (e) => {
    const b = e.target.closest('[data-fee]');
    if (!b) return;
    state.fee = Number(b.dataset.fee);
    $('fee').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  };
  $('review').onclick = review;
  $('confirm').onclick = confirmSend;

  // Recibir
  $('recv-addr').onclick = () => copy(state.saved.address, 'Dirección copiada');
  $('copy-addr').onclick = () => copy(state.saved.address, 'Dirección copiada');
  $('share').onclick = () => navigator.share({ title: 'Mi dirección WillkaCoin', text: currentRequestUri() }).catch(() => {});
  $('req-amount').oninput = renderReceive;
  $('req-memo').oninput = renderReceive;

  // Ajustes
  $('node-save').onclick = () => {
    const url = $('node-url').value.trim().replace(/\/$/, '');
    if (!/^https?:\/\/[^\s/]+(:\d+)?$/.test(url)) return toast('URL de nodo inválida');
    state.node = url;
    store.set(NODE_KEY, url);
    toast('Nodo guardado');
    refreshNetwork().then(refreshAccount);
  };
  $('show-key').onclick = () => {
    if (!confirm('Tu clave secreta se mostrará en pantalla. Asegúrate de que nadie esté mirando.')) return;
    $('settings-key').textContent = core.toHex(state.priv).match(/.{1,8}/g).join(' ');
    $('settings-secret').hidden = false;
  };
  $('lock').onclick = lock;
  $('claim-btn').onclick = claimTocapu;
  $('tp-send').onclick = sendTocapu;
  $('collection').onclick = (e) => {
    const c = e.target.closest('[data-tocapu]');
    if (c) showTocapu(Number(c.dataset.tocapu));
  };
  $('wipe').onclick = () => {
    if (confirm('¿Borrar la wallet de este dispositivo? Sin tu clave secreta perderás el acceso a tus WKA para siempre.') && confirm('¿Seguro? Esta acción no se puede deshacer.')) wipe();
  };
}

function wipe() {
  store.del(STORE);
  state.saved = null;
  state.priv = null;
  state.account = null;
  show('welcome');
  toast('Wallet eliminada de este dispositivo');
}

// ---------- inicio ----------
function readPaymentFromUrl() {
  const q = new URLSearchParams(location.search).get('pagar');
  if (q) state.pay = core.parsePaymentUri(q);
  if (q) history.replaceState(null, '', location.pathname);
}

bind();
readPaymentFromUrl();
if (state.saved) showUnlock(); else show('welcome');
refreshNetwork().then(refreshAccount);
setInterval(() => { refreshNetwork(); if (state.priv) refreshAccount(); }, 10_000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/wallet/sw.js', { scope: '/wallet' }).catch(() => {});
