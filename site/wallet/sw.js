// Service worker de WillkaWallet: guarda la app (no los datos de la red) para que abra rápido
// y funcione aunque la conexión sea mala. Las consultas al nodo siempre van a la red.
const CACHE = 'willkawallet-v14';
const SHELL = [
  '/wallet',
  '/wallet/wallet.css',
  '/wallet/app.js',
  '/wallet/wka-core.js',
  '/wallet/tocapu-art.js',
  '/wallet/vendor/noble-secp256k1-2.1.0.js',
  '/wallet/vendor/qrcode-generator-1.4.4.js',
  '/img/willkacoin-icon-192.png?v=7',
  '/img/willkacoin-logo-256.png?v=7',
  '/img/willkacoin-logo-512.png?v=7',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // el nodo: siempre red
  // Red primero (versión más reciente); si no hay conexión, la copia guardada
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
