// Bonus del cliente scritti dalla cassa in clienti/<scheda>/buoni/<codice> (sola lettura per l'app).
// Voce: { codice, importo (euro residui), valore_iniziale, emesso, stato: DISPONIBILE | RISCATTATO, ultimo_uso: gg/mm/aaaa | '' }.
import { numero, testo, dataItaliana } from './dati.js';

// Il codice finisce in un codice a barre CODE128 letto dalla cassa: solo caratteri sicuri.
const CODICE = /^[A-Za-z0-9-]{4,64}$/;
/** gg/mm/aaaa → aaaa-mm-gg, per ordinare; altri formati restano come sono. */
const ordinabile = data => testo(data).replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');

/** Bonus validi divisi in disponibili (dal più vecchio) e riscattati (dal più recente). */
export function elencoBuoni(dati) {
    if (!dati || typeof dati !== 'object' || Array.isArray(dati)) return { disponibili: [], riscattati: [] };
    const voci = Object.entries(dati).map(([chiave, b]) => {
        if (!b || typeof b !== 'object') return null;
        const codice = testo(b.codice) || chiave;
        if (!CODICE.test(codice)) return null;
        const importo = numero(b.importo) ?? 0, iniziale = numero(b.valore_iniziale);
        const riscattato = b.stato === 'RISCATTATO' || importo <= 0;
        return { codice, importo, iniziale: iniziale !== null && iniziale > importo ? iniziale : null,
            emesso: dataItaliana(b.emesso), ultimoUso: dataItaliana(b.ultimo_uso), riscattato,
            ordineEmesso: ordinabile(dataItaliana(b.emesso)), ordineUso: ordinabile(dataItaliana(b.ultimo_uso)) };
    }).filter(Boolean);
    const disponibili = voci.filter(v => !v.riscattato).sort((a, b) => a.ordineEmesso.localeCompare(b.ordineEmesso) || a.codice.localeCompare(b.codice));
    const riscattati = voci.filter(v => v.riscattato).sort((a, b) => b.ordineUso.localeCompare(a.ordineUso) || b.ordineEmesso.localeCompare(a.ordineEmesso));
    return { disponibili, riscattati };
}
export const euro = n => '€ ' + n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
