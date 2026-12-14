export function numero(value) {
    if (value === null || value === '' || typeof value === 'boolean') return null;
    const n = Number(typeof value === 'string' ? value.replace(',', '.') : value);
    return Number.isFinite(n) ? n : null;
}
export function messaggi(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    return Object.entries(value).filter(([,m]) => m && typeof m === 'object' && !Array.isArray(m))
        .map(([id,m]) => ({ ...m, id, tempo: (numero(m.timestamp) || 0) * (Number(m.timestamp) < 1e11 ? 1000 : 1) }))
        .sort((a,b) => a.tempo - b.tempo || a.id.localeCompare(b.id));
}
export const testo = value => typeof value === 'string' || typeof value === 'number' ? String(value) : '';
// La cassa registra AAAA-MM-GG; altri formati restano come sono.
export const dataItaliana = value => testo(value).replace(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/, '$3/$2/$1');
export function immagineSicura(value) {
    try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null; }
    catch { return null; }
}
export function ultimiPunti(value) {
    const movimenti = messaggi(value).filter(m => m.tipo === 'transazione' || (m.tipo !== 'chat' && m.punti_caricati != null));
    return numero(movimenti.at(-1)?.punti_caricati) ?? 0;
}
// Doppia spunta nel gestionale: ora (ms) dell'ultimo messaggio NON del cliente fra quelli indicati; 0 se nessuno.
// I timestamp sotto 1e12 sono in secondi (movimenti della cassa).
export function oraUltimaLettura(elenco) {
    let massimo = 0;
    for (const m of Array.isArray(elenco) ? elenco : []) {
        if (!m || m.mittente === 'cliente') continue;
        const t = numero(m.timestamp);
        if (t === null || t <= 0) continue;
        massimo = Math.max(massimo, Math.floor(t < 1e12 ? t * 1000 : t));
    }
    return massimo;
}
// Spunte sui messaggi del cliente: 'letto' se il negozio l'ha visto (letturaNegozio, ms, scritto dal gestionale), altrimenti 'inviato'.
// null per i messaggi del negozio. I timestamp sotto 1e12 sono in secondi.
const inMillisecondi = value => { const n = numero(value); return n === null || n <= 0 ? null : n < 1e12 ? n * 1000 : n; };
export function spunta(m, letturaNegozio) {
    if (!m || m.mittente !== 'cliente') return null;
    const t = inMillisecondi(m.timestamp), letto = inMillisecondi(letturaNegozio);
    return t !== null && letto !== null && t <= letto ? 'letto' : 'inviato';
}
