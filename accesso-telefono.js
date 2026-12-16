// Copia identica di Essenziale 2.1.9/moduli/accesso-telefono.js (gestionale, «Associa account app»).
// Accesso all'app Fidelity con il telefono. Firebase Authentication accetta solo email e password,
// quindi il numero diventa un indirizzo interno: 393331234567@telefono.invalid. Il dominio
// .invalid è riservato (RFC 2606): nessuna email può partire o arrivare lì.
// La STESSA regola deve stare nell'app Fidelity, altrimenti il cliente non riesce ad accedere.
//
// Regola: si tolgono spazi, trattini, punti, barre e parentesi. Con «+» o «00» davanti il prefisso
// internazionale è quello scritto; senza, un numero di 11 o più cifre che inizia con 39 lo ha già,
// tutti gli altri sono italiani e prendono 39. Il risultato ha da 8 a 15 cifre e non inizia con 0.
export const DOMINIO_TELEFONO = 'telefono.invalid';

export function numeroDaTelefono(testo) {
    if (typeof testo !== 'string') return null;
    let cifre = testo.trim().replace(/[\s\-./()]/g, '');
    if (cifre.startsWith('+')) cifre = cifre.slice(1);
    else if (cifre.startsWith('00')) cifre = cifre.slice(2);
    else if (!(cifre.length >= 11 && cifre.startsWith('39'))) cifre = '39' + cifre;
    return /^[1-9]\d{7,14}$/.test(cifre) ? cifre : null;
}

// Testo scritto dal cliente o dal negozio → { email, telefono }. Con la «@» è un'email vera
// (telefono null); altrimenti un telefono. null se non è né l'uno né l'altro.
export function accessoDaTesto(testo) {
    const valore = typeof testo === 'string' ? testo.trim() : '';
    if (valore.includes('@')) {
        const email = valore.toLowerCase();
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? { email, telefono: null } : null;
    }
    const numero = numeroDaTelefono(valore);
    return numero ? { email: numero + '@' + DOMINIO_TELEFONO, telefono: numero } : null;
}

// Per mostrarlo: «+39 3331234567» per gli account col telefono, l'email negli altri casi.
export function descriviAccesso(email) {
    const valore = String(email || '').toLowerCase();
    const [numero, dominio] = valore.split('@');
    if (dominio !== DOMINIO_TELEFONO || !/^\d+$/.test(numero)) return valore;
    return numero.startsWith('39') ? '+39 ' + numero.slice(2) : '+' + numero;
}
