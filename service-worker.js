/* Schedaofficina definitivo: niente precache del vecchio programma.
   Svuota le cache precedenti e lascia passare la rete, cosi' l'officina
   vede sempre la versione attuale allo stesso indirizzo. */
self.addEventListener('install', event => { self.skipWaiting(); });
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  event.respondWith(fetch(event.request));
});
