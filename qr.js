// Codice QR (ISO/IEC 18004) per i bonus: modalità byte, correzione d'errore M, versioni da 1 a 6 (fino a 106 byte).
// Nessuna libreria esterna: matrice di moduli (true = nero) da disegnare in SVG.

// Versioni 1-6, livello M: [codeword di correzione per blocco, numero di blocchi].
const CORREZIONE_M = [null, [10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4]];
const ALLINEAMENTO = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]];
const MAX_VERSIONE = 6;

// Moduli disponibili per i dati (formula standard, senza informazioni di versione: v < 7).
const moduliDati = v => { let n = (16 * v + 128) * v + 64; if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; } return n; };
export const codewordTotali = v => Math.floor(moduliDati(v) / 8);
export const codewordDati = v => codewordTotali(v) - CORREZIONE_M[v][0] * CORREZIONE_M[v][1];

// Aritmetica in GF(256) con il polinomio 0x11D.
function moltiplica(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; }
    return z;
}
function divisore(grado) {
    const r = new Array(grado).fill(0); r[grado - 1] = 1;
    let radice = 1;
    for (let i = 0; i < grado; i++) {
        for (let j = 0; j < r.length; j++) { r[j] = moltiplica(r[j], radice); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
        radice = moltiplica(radice, 2);
    }
    return r;
}
export function resto(dati, div) {
    const r = new Array(div.length).fill(0);
    for (const b of dati) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= moltiplica(c, f); }); }
    return r;
}

/** Codeword finali (dati + correzione, intercalati) per i byte e la versione. */
function codeword(byte, v) {
    const bit = [];
    const metti = (valore, n) => { for (let i = n - 1; i >= 0; i--) bit.push((valore >>> i) & 1); };
    metti(0b0100, 4); metti(byte.length, 8); for (const b of byte) metti(b, 8);
    const capacita = codewordDati(v) * 8;
    metti(0, Math.min(4, capacita - bit.length));
    metti(0, (8 - bit.length % 8) % 8);
    for (let pad = 0xEC; bit.length < capacita; pad ^= 0xEC ^ 0x11) metti(pad, 8);
    const dati = []; for (let i = 0; i < bit.length; i += 8) dati.push(parseInt(bit.slice(i, i + 8).join(''), 2));
    const [ecc, blocchi] = CORREZIONE_M[v], totali = codewordTotali(v), corti = blocchi - totali % blocchi, lunghezzaCorta = Math.floor(totali / blocchi);
    const div = divisore(ecc), gruppi = [];
    for (let i = 0, k = 0; i < blocchi; i++) {
        const n = lunghezzaCorta - ecc + (i < corti ? 0 : 1), parte = dati.slice(k, k + n); k += n;
        gruppi.push({ dati: parte, ecc: resto(parte, div) });
    }
    const uscita = [], massimo = Math.max(...gruppi.map(g => g.dati.length));
    for (let i = 0; i < massimo; i++) for (const g of gruppi) if (i < g.dati.length) uscita.push(g.dati[i]);
    for (let i = 0; i < ecc; i++) for (const g of gruppi) uscita.push(g.ecc[i]);
    return uscita;
}

export const MASCHERE = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0,
    (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0
];
/** 15 bit del formato per il livello M (bit di livello 00) e la maschera. */
export function bitFormato(maschera) {
    const dati = maschera; let r = dati;
    for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
    return ((dati << 10) | r) ^ 0x5412;
}
/** Moduli di servizio (posizionamento, sincronismo, allineamento, formato) e loro colore, per una versione. */
export function schema(v) {
    const lato = 17 + 4 * v, m = Array.from({ length: lato }, () => new Array(lato).fill(false)), servizio = Array.from({ length: lato }, () => new Array(lato).fill(false));
    const imposta = (x, y, nero) => { m[y][x] = nero; servizio[y][x] = true; };
    for (let i = 0; i < lato; i++) { imposta(6, i, i % 2 === 0); imposta(i, 6, i % 2 === 0); }
    const ricerca = (cx, cy) => {
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
            const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
            if (x >= 0 && x < lato && y >= 0 && y < lato) imposta(x, y, d !== 2 && d !== 4);
        }
    };
    ricerca(3, 3); ricerca(lato - 4, 3); ricerca(3, lato - 4);
    const pos = ALLINEAMENTO[v];
    for (const ax of pos) for (const ay of pos) {
        if ((ax === 6 && ay === 6) || (ax === 6 && ay === pos.at(-1)) || (ax === pos.at(-1) && ay === 6)) continue;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) imposta(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
    return { lato, m, servizio, imposta };
}
function disegnaFormato({ lato, imposta }, maschera) {
    const f = bitFormato(maschera), bit = i => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) imposta(8, i, bit(i));
    imposta(8, 7, bit(6)); imposta(8, 8, bit(7)); imposta(7, 8, bit(8));
    for (let i = 9; i < 15; i++) imposta(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) imposta(lato - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) imposta(8, lato - 15 + i, bit(i));
    imposta(8, lato - 8, true); // modulo sempre nero
}
/** Ordine di lettura dei moduli dati (zigzag a colonne di due, da destra). */
export function percorso(lato, servizio) {
    const celle = [];
    for (let destra = lato - 1; destra >= 1; destra -= 2) {
        if (destra === 6) destra = 5;
        for (let passo = 0; passo < lato; passo++) for (let j = 0; j < 2; j++) {
            const x = destra - j, su = ((destra + 1) & 2) === 0, y = su ? lato - 1 - passo : passo;
            if (!servizio[y][x]) celle.push([x, y]);
        }
    }
    return celle;
}
// Penalità standard per scegliere la maschera più leggibile.
function penalita(m) {
    const n = m.length; let p = 0;
    const righe = [...m, ...m[0].map((_, x) => m.map(r => r[x]))];
    for (const riga of righe) {
        for (let i = 0, serie = 1; i < n; i++) {
            serie = i > 0 && riga[i] === riga[i - 1] ? serie + 1 : 1;
            if (serie === 5) p += 3; else if (serie > 5) p += 1;
        }
        const s = riga.map(b => b ? 1 : 0).join('');
        for (const motivo of ['10111010000', '00001011101']) for (let i = s.indexOf(motivo); i >= 0; i = s.indexOf(motivo, i + 1)) p += 40;
    }
    for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
    const neri = m.flat().filter(Boolean).length, totale = n * n;
    p += Math.max(0, Math.ceil(Math.abs(neri * 20 - totale * 10) / totale) - 1) * 10;
    return p;
}

/** Matrice del QR per il testo (UTF-8), livello M. Errore se troppo lungo. */
export function creaQR(testo) {
    const byte = [...new TextEncoder().encode(String(testo))];
    let v = 1; while (v <= MAX_VERSIONE && byte.length + 2 > codewordDati(v)) v++;
    if (v > MAX_VERSIONE) throw new Error('Testo troppo lungo per il codice QR.');
    const cw = codeword(byte, v);
    let migliore = null;
    for (let maschera = 0; maschera < 8; maschera++) {
        const s = schema(v); disegnaFormato(s, maschera);
        percorso(s.lato, s.servizio).forEach(([x, y], i) => {
            const bit = i < cw.length * 8 && ((cw[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
            s.m[y][x] = bit !== MASCHERE[maschera](x, y);
        });
        const p = penalita(s.m);
        if (!migliore || p < migliore.p) migliore = { p, m: s.m, versione: v, maschera };
    }
    return { moduli: migliore.m, versione: migliore.versione, maschera: migliore.maschera };
}

/** Disegna il QR in un elemento <svg>, con margine bianco di 4 moduli. */
export function disegnaQR(svg, testo, margine = 4) {
    const { moduli } = creaQR(testo), lato = moduli.length + 2 * margine;
    let d = '';
    moduli.forEach((riga, y) => riga.forEach((nero, x) => { if (nero) d += 'M' + (x + margine) + ' ' + (y + margine) + 'h1v1h-1z'; }));
    const ns = 'http://www.w3.org/2000/svg', fondo = document.createElementNS(ns, 'rect'), forma = document.createElementNS(ns, 'path');
    fondo.setAttribute('width', lato); fondo.setAttribute('height', lato); fondo.setAttribute('fill', '#fff');
    forma.setAttribute('d', d); forma.setAttribute('fill', '#000');
    svg.setAttribute('viewBox', '0 0 ' + lato + ' ' + lato); svg.setAttribute('shape-rendering', 'crispEdges');
    svg.replaceChildren(fondo, forma);
}
