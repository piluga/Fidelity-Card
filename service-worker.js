const CACHE = 'fidelity-app-ab518c7bebed8d2c'; // FIDELITY_TEMPLATE_VENDITA_SOLO_DUE_V1 // FIDELITY_ELIMINA_CLIENTE_SYNC_V1
const ASSETS = ['./', './index.html', './style.css', './tema.js', './installa.html', './installa.js', './avvio.js', './app.js', './firebase-client.js', './firebase-config.js', './dati.js', './foto.js', './orari.js', './stato-negozio.js', './jsbarcode.js', './manifest.json', './icone/user-avatar.svg', './icone/icon-192.png', './icone/icon-512.png', './icone/icon-maskable-512.png', './icone/apple-180.png'];
const urls = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(path => new Request(path, { cache: 'reload' }))))));
self.addEventListener('activate', event => event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('fidelity-app-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
})()));
// La nuova versione resta in attesa finché il cliente preme «Aggiorna ora» o chiude del tutto l'app.
self.addEventListener('message', event => { if (event.data === 'ATTIVA') self.skipWaiting(); });
self.addEventListener('fetch', event => {
    // Mai cache di Firebase, token, richieste POST o immagini private/esterne.
    if (event.request.method !== 'GET' || !urls.has(event.request.url)) return;
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(event.request)) || fetch(event.request)));
});
