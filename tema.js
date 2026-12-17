// Caricato prima della pagina: applica subito colore, stile e dimensione del testo, senza lampeggi. I colori sono in style.css.
(() => {
    const radice = document.documentElement, predefinito = radice.dataset.tema;
    const chiave = 'fidelity.tema.' + radice.dataset.app; // A e B possono stare sullo stesso dominio.
    const chiaveAspetto = 'fidelity.aspetto.' + radice.dataset.app;
    const elenco = { cobalto:'Cobalto', bottiglia:'Bottiglia', prugna:'Prugna', terracotta:'Terracotta', petrolio:'Petrolio', grafite:'Grafite',
        bordeaux:'Bordeaux', oro:'Oro', cipria:'Cipria', notte:'Notte', viola:'Viola', oliva:'Oliva' };
    // Scelte di questo dispositivo; il primo valore di ogni elenco è il predefinito.
    const SCELTE = {
        stile: ['bicolore', 'monocolore'],
        testo: ['normale', 'grande', 'molto-grande'],
        avvio: ['dashboard-screen', 'bonus-screen', 'messages-screen']
    };
    const HOME = ['euro', 'punti', 'data', 'promo', 'avvisoBonus'];
    function applica(id) {
        radice.dataset.tema = Object.hasOwn(elenco, id) ? id : predefinito;
        document.querySelector('meta[name=theme-color]').content = getComputedStyle(radice).getPropertyValue('--brand').trim();
    }
    // Valori non validi o mancanti tornano al predefinito.
    function pulisci(dati) {
        const sorgente = dati && typeof dati === 'object' ? dati : {}, home = sorgente.home && typeof sorgente.home === 'object' ? sorgente.home : {};
        const esito = { home: {} };
        for (const [campo, valori] of Object.entries(SCELTE)) esito[campo] = valori.includes(sorgente[campo]) ? sorgente[campo] : valori[0];
        for (const voce of HOME) esito.home[voce] = home[voce] !== false;
        return esito;
    }
    let aspetto = pulisci(null);
    function applicaAspetto() { radice.dataset.stile = aspetto.stile; radice.dataset.testo = aspetto.testo; }
    let scelto = null;
    try { scelto = localStorage.getItem(chiave); } catch { /* Resta il colore predefinito. */ }
    try { aspetto = pulisci(JSON.parse(localStorage.getItem(chiaveAspetto))); } catch { /* Restano le scelte predefinite. */ }
    applica(scelto); applicaAspetto();
    // Con un accesso salvato la pagina parte dal caricamento invece che dal modulo di accesso (vedi app.js).
    try { if (radice.dataset.sessione && localStorage.getItem(radice.dataset.sessione)) radice.dataset.avvio = 'salvato'; } catch { /* Modulo di accesso. */ }
    if (radice.dataset.avvio) setTimeout(() => radice.removeAttribute('data-avvio'), 20000); // Mai bloccata sul caricamento.
    globalThis.FidelityTema = {
        elenco, SCELTE, HOME, get attuale() { return radice.dataset.tema; },
        get aspetto() { return structuredClone(aspetto); },
        scegli(id) {
            applica(id);
            try { localStorage.setItem(chiave, radice.dataset.tema); return true; } catch { return false; }
        },
        /** Cambia una scelta (campo di SCELTE, oppure 'home' con { voce: true/false }); true se salvata sul dispositivo. */
        imposta(campo, valore) {
            aspetto = pulisci(campo === 'home' ? { ...aspetto, home: { ...aspetto.home, ...valore } } : { ...aspetto, [campo]: valore });
            applicaAspetto();
            try { localStorage.setItem(chiaveAspetto, JSON.stringify(aspetto)); return true; } catch { return false; }
        }
    };
})();
