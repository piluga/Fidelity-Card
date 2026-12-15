// Notifiche push lato app: stato del dispositivo, iscrizione al servizio push del browser e dati da salvare in Firebase.
const b64u = byte => { let s = ''; for (const b of new Uint8Array(byte)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export function daB64u(testo) {
    const s = testo.replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(s + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));
}
/** Perché le notifiche non si possono usare su questo dispositivo, oppure '' se si possono. */
export function limite(ambiente = globalThis) {
    const nav = ambiente.navigator ?? {};
    const ios = /iPhone|iPad|iPod/.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
    const installata = nav.standalone === true || ambiente.matchMedia?.('(display-mode: standalone)').matches === true;
    if (!('serviceWorker' in nav) || !('PushManager' in ambiente) || !('Notification' in ambiente))
        return ios && !installata ? 'ios-installa' : 'non-supportato';
    if (ambiente.Notification.permission === 'denied') return 'bloccato';
    return '';
}
/** Identificativo dell'iscrizione in Firebase: 32 caratteri esadecimali dall'indirizzo del servizio push. */
export async function idIscrizione(endpoint) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint)));
    return [...hash.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** Indirizzo e chiavi dell'iscrizione, come li vuole il servizio notifiche. */
export function datiIscrizione(iscrizione) {
    const p256dh = iscrizione.getKey('p256dh'), auth = iscrizione.getKey('auth');
    if (!p256dh || !auth) throw new Error('Iscrizione senza chiavi.');
    return { endpoint: iscrizione.endpoint, p256dh: b64u(p256dh), auth: b64u(auth) };
}
/** true se l'iscrizione è stata fatta con questa chiave pubblica (dopo un cambio di chiavi va rifatta). */
export function stessaChiave(iscrizione, chiave) {
    const usata = iscrizione.options?.applicationServerKey;
    return !usata || b64u(usata) === chiave.replace(/=+$/, '');
}
