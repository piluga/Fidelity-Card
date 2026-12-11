// Caricato prima della pagina: applica subito il colore scelto, senza lampeggi. I colori sono in style.css.
(() => {
    const radice = document.documentElement, predefinito = radice.dataset.tema;
    const chiave = 'fidelity.tema.' + radice.dataset.app; // A e B possono stare sullo stesso dominio.
    const elenco = { cobalto:'Cobalto', bottiglia:'Bottiglia', prugna:'Prugna', terracotta:'Terracotta', petrolio:'Petrolio', grafite:'Grafite' };
    function applica(id) {
        radice.dataset.tema = Object.hasOwn(elenco, id) ? id : predefinito;
        document.querySelector('meta[name=theme-color]').content = getComputedStyle(radice).getPropertyValue('--brand').trim();
    }
    let scelto = null;
    try { scelto = localStorage.getItem(chiave); } catch { /* Resta il colore predefinito. */ }
    applica(scelto);
    // Con un accesso salvato la pagina parte dal caricamento invece che dal modulo di accesso (vedi app.js).
    try { if (radice.dataset.sessione && localStorage.getItem(radice.dataset.sessione)) radice.dataset.avvio = 'salvato'; } catch { /* Modulo di accesso. */ }
    if (radice.dataset.avvio) setTimeout(() => radice.removeAttribute('data-avvio'), 20000); // Mai bloccata sul caricamento.
    globalThis.FidelityTema = {
        elenco, get attuale() { return radice.dataset.tema; },
        scegli(id) {
            applica(id);
            try { localStorage.setItem(chiave, radice.dataset.tema); return true; } catch { return false; }
        }
    };
})();
