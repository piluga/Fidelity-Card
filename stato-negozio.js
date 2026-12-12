// Stato aperto/chiuso pubblicato dal gestionale in /stato_negozio: { aperto: true|false, aggiornato: millisecondi }.
// Il gestionale acceso rinnova il segnale ogni 5 minuti: oltre 15 minuti senza segnale il negozio risulta chiuso
// (PC spento, programma chiuso o senza internet).
export const VALIDITA_SEGNALE = 15 * 60 * 1000;
export const GIORNI = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];

/** 'aperto', 'chiuso' o 'sconosciuto' (gestionale non ancora aggiornato o dato non valido). */
export function interpretaStato(dato, adesso = Date.now()) {
    if (!dato || typeof dato !== 'object' || typeof dato.aperto !== 'boolean' || !Number.isFinite(dato.aggiornato)) return 'sconosciuto';
    if (!dato.aperto) return 'chiuso';
    const eta = adesso - dato.aggiornato;
    return eta >= -5 * 60 * 1000 && eta <= VALIDITA_SEGNALE ? 'aperto' : 'chiuso'; // Tollera piccoli scarti d'orologio.
}

const ORA = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Orari validati, dal lunedì alla domenica; null se mancanti o scritti male. */
export function orariValidi(orari) {
    if (!Array.isArray(orari) || orari.length !== 7) return null;
    const ok = orari.every(fasce => Array.isArray(fasce) && fasce.length <= 3 &&
        fasce.every(f => Array.isArray(f) && f.length === 2 && ORA.test(f[0]) && ORA.test(f[1]) && f[0] < f[1]));
    return ok ? orari : null;
}
/** Indice nell'elenco degli orari (0 = lunedì) del giorno indicato. */
export const indiceGiorno = data => (data.getDay() + 6) % 7;

// Orari impostati dal gestionale in /orari_negozio: { lun: '09:30-13:00 16:30-20:00', …, dom: '', aggiornato }.
// Ogni giorno è un testo con fino a tre fasce «HH:MM-HH:MM» separate da uno spazio; testo vuoto = chiuso.
export const CHIAVI_GIORNI = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
/** Orari del gestionale nel formato di orari.js; null se mancanti o scritti male. */
export function orariDaCloud(dato) {
    if (!dato || typeof dato !== 'object') return null;
    const elenco = CHIAVI_GIORNI.map(k => typeof dato[k] !== 'string' ? null
        : dato[k].trim() ? dato[k].trim().split(/\s+/).map(f => f.split('-')) : []);
    return elenco.includes(null) ? null : orariValidi(elenco);
}
