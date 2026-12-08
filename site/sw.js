/* Offline režim: aplikace se načte i bez internetu, data se zkusí vždy stáhnout čerstvá.
   Při změně souborů zvyšte číslo verze, aby se stará mezipaměť zahodila. */
var CACHE = 'radar-v3';
var SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'ai.js', 'diff.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/leaflet.markercluster.js', 'vendor/MarkerCluster.css', 'vendor/xlsx.full.min.js', 'data/data.json'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; /* dlaždice mapy a ostatní cizí adresy neukládáme */
  var isData = /\/data\/data\.json$/.test(url.pathname);
  if (isData) {
    /* data: nejdřív síť, při výpadku poslední uložená verze */
    e.respondWith(fetch(req).then(function (r) {
      var copy = r.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
      return r;
    }).catch(function () { return caches.match(req); }));
    return;
  }
  /* ostatní: z mezipaměti, na pozadí se obnoví */
  e.respondWith(caches.match(req).then(function (hit) {
    var net = fetch(req).then(function (r) {
      if (r && r.ok) { var copy = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
      return r;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});
