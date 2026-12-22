// RiderBike — service worker.
// SPDX-License-Identifier: AGPL-3.0-or-later
// Pages et code : réseau d'abord, cache en secours (hors ligne).
// Données lourdes des parcours (relief, bâtiments, LiDAR, photos, textures, cycliste) : cache
// d'abord (0.18.2), dans un cache propre à la version de l'appli (`?v=` de l'enregistrement) :
// un parcours déjà ouvert se recharge sans réseau, et une nouvelle version repart de zéro.
const CACHE = 'riderbike-v1';
const VERSION = new URL(self.location.href).searchParams.get('v') || '0';
const DATA = `riderbike-data-${VERSION}`;
const HEAVY = /\/(parcours|balade|pbr|avatar|textures|decor|hdri|logo)\//;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('riderbike-data-') && k !== DATA).map((k) => caches.delete(k))))
      // Les données lourdes copiées avant 0.18.2 dans le cache des pages n'y servent plus.
      .then(() => caches.open(CACHE))
      .then((c) => c.keys().then((reqs) => Promise.all(reqs.filter((r) => HEAVY.test(new URL(r.url).pathname)).map((r) => c.delete(r)))))
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (HEAVY.test(url.pathname) && !req.headers.has('range')) {
    e.respondWith(
      caches.open(DATA).then((c) =>
        c.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              if (res.ok && res.status === 200) c.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
    return;
  }
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || Response.error())),
  );
});
