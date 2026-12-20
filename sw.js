/* Service worker : application utilisable hors ligne. */
const VERSION = 'locatif-v2';
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'logic.js', 'holidays.js', 'files.js', 'sync.js', 'manifest.webmanifest',
  'vendor/chart.umd.js', 'vendor/firebase-app-compat.js', 'vendor/firebase-auth-compat.js', 'vendor/firebase-firestore-compat.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Firebase / API : jamais en cache (Firestore gère sa propre persistance hors ligne)
  if (url.origin !== location.origin && !/gstatic\.com\/firebasejs/.test(url.href)) return;
  // Fichiers de l'app : réseau d'abord (mises à jour), cache en secours
  e.respondWith(
    fetch(req).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(m => m || (req.mode === 'navigate' ? caches.match('index.html') : undefined)))
  );
});
