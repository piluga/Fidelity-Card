// Pagina aperta dal QR code: riconosce se l'app è installata e propone il modo giusto per installarla.
(() => {
    const agente = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(agente) || (/Macintosh/.test(agente) && navigator.maxTouchPoints > 1);
    const android = /Android/.test(agente);
    const interno = /FBAN|FBAV|Instagram|Line\/|; wv\)/.test(agente); // Finestre dentro altre app: non possono installare.
    // Il QR letto da un telefono con l'app può aprire direttamente l'app: si va subito alla tessera.
    if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) { location.replace('./index.html'); return; }

    let proposta = null, stato = 'controllo';
    function mostra(nuovo) {
        stato = nuovo;
        document.querySelectorAll('[data-stato]').forEach(el => el.classList.toggle('hidden', el.dataset.stato !== nuovo));
        document.getElementById('continua').classList.toggle('hidden', ['controllo', 'installata', 'corso', 'fatto'].includes(nuovo));
    }
    // Il browser invia questo evento solo se l'app non è installata.
    addEventListener('beforeinstallprompt', event => { event.preventDefault(); proposta = event; mostra('installa'); });
    addEventListener('appinstalled', () => { proposta = null; mostra('fatto'); });
    document.getElementById('btn-installa').addEventListener('click', async event => {
        if (!proposta) return;
        const richiesta = proposta; proposta = null; event.target.disabled = true; // Ogni proposta vale una volta sola.
        let esito = 'dismissed';
        try { await richiesta.prompt(); esito = (await richiesta.userChoice).outcome; } catch { /* Restano le istruzioni manuali. */ }
        event.target.disabled = false;
        if (stato === 'fatto' || proposta) return;
        mostra(esito === 'accepted' ? 'corso' : 'manuale');
    });

    async function controlla() {
        if (interno) {
            if (android) {
                const link = document.getElementById('apri-chrome');
                link.href = 'intent://' + location.host + location.pathname + '#Intent;scheme=https;package=com.android.chrome;end';
                link.classList.remove('hidden'); document.getElementById('esterno-testo').textContent = 'Da qui non si può installare l’app. Apri questa pagina in Chrome.';
            }
            mostra('esterno'); return;
        }
        if (ios) { mostra('ios'); return; } // iPhone non comunica alle pagine se l'app è installata.
        let installate = [];
        try { installate = await navigator.getInstalledRelatedApps?.() ?? []; } catch { /* Non disponibile in tutti i browser. */ }
        if (stato !== 'controllo') return;
        if (installate.length) { mostra('installata'); return; }
        // Alcuni browser non propongono l'installazione: dopo una breve attesa si mostrano le istruzioni.
        setTimeout(() => { if (stato === 'controllo') mostra(android ? 'manuale' : 'computer'); }, 3000);
    }
    controlla();
    if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('./service-worker.js').catch(() => {});
})();
