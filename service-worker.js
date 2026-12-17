const CACHE = 'fidelity-app-454454b1f6d3de0b'; // FIDELITY_TEMPLATE_VENDITA_SOLO_DUE_V1 // FIDELITY_ELIMINA_CLIENTE_SYNC_V1
const ASSETS = ['./', './index.html', './style.css', './tema.js', './installa.html', './installa.js', './avvio.js', './app.js', './firebase-client.js', './firebase-config.js', './dati.js', './foto.js', './orari.js', './stato-negozio.js', './notifiche.js', './notifiche-config.js', './accesso-telefono.js', './buoni.js', './qr.js', './jsbarcode.js', './manifest.json', './icone/user-avatar.svg', './icone/icon-192.png', './icone/icon-512.png', './icone/icon-maskable-512.png', './icone/apple-180.png', './icone/badge-96.png'];
const urls = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS.map(path => new Request(path, { cache: 'reload' }))))));
self.addEventListener('activate', event => event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('fidelity-app-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
})()));
// La nuova versione resta in attesa finché il cliente preme «Aggiorna ora» o chiude del tutto l'app.
self.addEventListener('message', event => { if (event.data === 'ATTIVA') self.skipWaiting(); });
// Notifiche: il testo arriva cifrato dal servizio notifiche; un tocco apre (o porta avanti) l'app sui messaggi.
self.addEventListener('push', event => {
    let dati = {}; try { dati = event.data?.json() ?? {}; } catch { /* Testo predefinito. */ }
    const titolo = typeof dati.titolo === 'string' && dati.titolo.trim() ? dati.titolo.trim().slice(0, 80) : 'Nuovo messaggio';
    const testo = typeof dati.testo === 'string' && dati.testo.trim() ? dati.testo.trim().slice(0, 300) : 'Apri l’app per leggerlo.';
    event.waitUntil((async () => {
        await self.registration.showNotification(titolo, { body: testo, icon: new URL('./icone/icon-192.png', self.registration.scope).href,
            badge: new URL('./icone/badge-96.png', self.registration.scope).href, // Android: icona piccola nella barra di stato.
            tag: 'fidelity-messaggi', renotify: true, data: { url: new URL('./index.html#messaggi', self.registration.scope).href } });
        for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ tipo: 'nuovoMessaggio' });
    })());
});
// Il servizio push del browser ha rinnovato l'iscrizione: se ne fa una nuova con la stessa chiave;
// l'app, alla prossima apertura o se è aperta, la salva in Firebase al posto della vecchia.
self.addEventListener('pushsubscriptionchange', event => {
    const chiave = event.oldSubscription?.options?.applicationServerKey;
    event.waitUntil((async () => {
        if (chiave && !(await self.registration.pushManager.getSubscription()))
            await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chiave }).catch(() => {});
        for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ tipo: 'iscrizioneCambiata' });
    })());
});
self.addEventListener('notificationclick', event => {
    event.notification.close();
    event.waitUntil((async () => {
        const finestre = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const app = finestre.find(c => c.url.startsWith(self.registration.scope));
        if (app) { await app.focus().catch(() => {}); app.postMessage({ tipo: 'apriMessaggi' }); return; }
        await self.clients.openWindow(event.notification.data?.url || self.registration.scope);
    })());
});
self.addEventListener('fetch', event => {
    // Mai cache di Firebase, token, richieste POST o immagini private/esterne.
    if (event.request.method !== 'GET' || !urls.has(event.request.url)) return;
    event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(event.request)) || fetch(event.request)));
});
