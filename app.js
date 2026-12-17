import { firebaseConfig, fotoAttive } from './firebase-config.js';
import { creaClient } from './firebase-client.js';
import { numero, messaggi, testo, dataItaliana, immagineSicura, ultimiPunti, oraUltimaLettura, spunta } from './dati.js';
import { preparaAvatar, preparaFoto } from './foto.js';
import { orari as orariNegozio } from './orari.js';
import { GIORNI, indiceGiorno, interpretaStato, orariDaCloud, orariValidi } from './stato-negozio.js';
import { chiaveNotifiche } from './notifiche-config.js';
import { limite, idIscrizione, datiIscrizione, stessaChiave, daB64u } from './notifiche.js';
import { accessoDaTesto } from './accesso-telefono.js';
import { elencoBuoni, euro } from './buoni.js';
import { disegnaQR } from './qr.js';

const $ = id => document.getElementById(id);
// Fidelity A e B possono stare sullo stesso dominio: ogni progetto conserva il proprio accesso.
const SESSION_KEY = 'fidelity.auth.v2' + (firebaseConfig.projectId === 'fidelity-gestionale' ? '' : '.' + firebaseConfig.projectId);
let generazione = 0, profilo = null, timer = null, polling = false, errori = 0;
let ricorda = false, email = '', selezione = false, invio = false, bozza = null;
let prefs = {}, letti = new Set(), eliminati = new Set(), eliminazioneDisponibile = false, eliminazioneInCorso = false, screen = 'login-screen'; // FIDELITY_ELIMINA_CLIENTE_SYNC_V1
let foto = null;
// Guasti passeggeri: all'avvio non devono eliminare l'accesso salvato con «Resta collegato».
const ERRORI_TEMPORANEI = new Set(['RETE','SERVIZIO','LIMITE','RISPOSTA']);
let attesaAccesso = false;
// Controllo leggero frequente; rilettura completa solo se qualcosa cambia o dopo due minuti.
const INTERVALLO_CONTROLLO = 10000, INTERVALLO_COMPLETO = 120000;
let ultimaLettura = 0;
const immaginiAperte = new Set();
function liberaImmagini() { immaginiAperte.forEach(url => URL.revokeObjectURL(url)); immaginiAperte.clear(); }
function leggiLocale(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function salvaLocale(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
function rimuoviLocale(key) { try { localStorage.removeItem(key); } catch { /* Prosegue comunque la chiusura della sessione in memoria. */ } }
const api = creaClient(firebaseConfig, { onSession(session) {
    if (ricorda) { try { salvaLocale(SESSION_KEY, { ...session, email }); } catch { ricorda = false; } }
} });
const scope = kind => 'fidelity.v2.' + api.uid + '.' + profilo.scheda + '.' + kind;
function erroreLogin(message = '') { $('login-error').textContent = message; $('login-error').style.display = message ? 'block' : 'none'; }
function avviso(message, title = 'Avviso') { $('alert-title').textContent = title; $('alert-message').textContent = message; $('alert-modal').classList.add('active'); }
function gestisciErrore(error, gen) {
    if (gen !== generazione) return;
    if (error.code === 'SESSIONE' || error.code === 'ASSOCIAZIONE' || error.code === 'PERMESSI') {
        logout(); erroreLogin(error.message);
    } else avviso(error.message || 'Operazione non riuscita. Riprova.');
}
function naviga(id) {
    if (id !== 'login-screen' && !profilo) return;
    if (id !== screen) scrollTo(0, 0); // Ogni pagina si apre dall'inizio.
    if (id !== 'messages-screen' && selezione) annullaSelezione();
    if (id !== screen) chiudiBuono();
    screen = id;
    document.querySelectorAll('.screen').forEach(el => el.classList.toggle('active', el.id === id));
    document.querySelectorAll('[data-screen]').forEach(el => el.classList.toggle('active', el.dataset.screen === id));
    $('bottom-nav').classList.toggle('hidden', !profilo);
    if (id === 'messages-screen') { renderMessaggi(true); aggiornaBadge(); }
    if (id === 'orari-screen') { renderOrari(); leggiStato(); leggiOrari(); }
    if (id === 'settings-screen') mostraNotifiche();
    if (id === 'bonus-screen') { mostraBuoni(); leggiBuoni(); }
}
// Notifiche push: l'iscrizione del telefono va in Firebase, la cassa la usa quando scrive al cliente.
// salvata = id dell'iscrizione già scritta in Firebase in questo accesso.
const notifica = { registrazione: null, iscrizione: null, id: '', salvata: '', occupato: false };
// Il cliente le ha attivate su questo telefono: se l'iscrizione sparisce da sola (rinnovo del browser,
// aggiornamenti del telefono) si rifà senza chiedere niente. Si toglie con «Disattiva notifiche» o uscendo.
const voluteNotifiche = () => { try { return leggiLocale(scope('notifiche'), false) === true; } catch { return false; } };
function ricordaNotifiche(si) { try { if (si) salvaLocale(scope('notifiche'), true); else rimuoviLocale(scope('notifiche')); } catch { /* Solo un promemoria. */ } }
let apriMessaggi = location.hash === '#messaggi';
const TESTI_NOTIFICHE = {
    'ios-installa': ['Su iPhone le notifiche arrivano solo con l’app aggiunta alla schermata Home (iOS 16.4 o successivo): in Safari premi Condividi, poi Aggiungi alla schermata Home, e apri l’app da lì.', ''],
    'non-supportato': ['Questo browser non può ricevere notifiche.', ''],
    bloccato: ['Le notifiche sono bloccate per questa app: puoi riattivarle dalle impostazioni del telefono o del browser.', ''],
    spento: ['Ricevi un avviso sul telefono quando il negozio ti scrive.', 'Attiva notifiche'],
    attivo: ['Notifiche attive su questo dispositivo.', 'Disattiva notifiche']
};
async function statoNotifiche() {
    if (!chiaveNotifiche) return 'nascosto';
    const motivo = limite(); if (motivo) return motivo;
    notifica.registrazione ||= await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 10000))]);
    if (!notifica.registrazione) return 'non-supportato';
    const push = notifica.registrazione.pushManager;
    let iscrizione = await push.getSubscription();
    // Chiave del servizio cambiata: l'iscrizione vecchia non riceve più niente.
    if (iscrizione && !stessaChiave(iscrizione, chiaveNotifiche)) { await iscrizione.unsubscribe().catch(() => {}); iscrizione = null; }
    // Sparita senza che il cliente l'abbia disattivata: con il permesso già dato si rifà da sola.
    if (!iscrizione && Notification.permission === 'granted' && voluteNotifiche())
        iscrizione = await push.subscribe({ userVisibleOnly: true, applicationServerKey: daB64u(chiaveNotifiche) }).catch(() => null);
    notifica.iscrizione = iscrizione; notifica.id = iscrizione ? await idIscrizione(iscrizione.endpoint) : '';
    return iscrizione ? 'attivo' : 'spento';
}
async function mostraNotifiche() {
    if (notifica.occupato) return; // cambiaNotifiche aggiorna la scheda quando ha finito.
    const gen = generazione; let stato;
    try { stato = await statoNotifiche(); } catch { stato = 'non-supportato'; }
    if (gen !== generazione || !profilo) return;
    $('card-notifiche').classList.toggle('hidden', stato === 'nascosto');
    if (stato === 'nascosto') return;
    const [testo, pulsante] = TESTI_NOTIFICHE[stato], button = $('btn-notifiche');
    $('notifiche-testo').textContent = testo;
    button.textContent = pulsante; button.dataset.stato = stato; button.classList.toggle('hidden', !pulsante);
    button.classList.toggle('icon-btn-small', stato === 'attivo');
    // Una volta per accesso, e a ogni iscrizione nuova, la riscrive in Firebase: se la cassa l'aveva tolta,
    // le regole sono arrivate dopo o il browser l'ha rinnovata, torna a posto.
    if (stato === 'attivo') {
        ricordaNotifiche(true);
        if (notifica.salvata !== notifica.id) {
            const id = notifica.id; notifica.salvata = id;
            api.salvaNotifiche(id, datiIscrizione(notifica.iscrizione)).catch(() => { if (gen === generazione && notifica.salvata === id) notifica.salvata = ''; });
        }
    }
}
async function cambiaNotifiche() {
    if (notifica.occupato || !profilo) return;
    const gen = generazione, button = $('btn-notifiche'), attivo = button.dataset.stato === 'attivo';
    notifica.occupato = true; button.disabled = true;
    try {
        if (attivo) {
            const { iscrizione, id } = notifica;
            ricordaNotifiche(false);
            if (iscrizione) { await api.togliNotifiche(id).catch(() => {}); await iscrizione.unsubscribe().catch(() => {}); }
            notifica.iscrizione = null; notifica.id = ''; notifica.salvata = '';
        } else {
            if (!notifica.registrazione) throw new Error('Le notifiche non sono disponibili su questo dispositivo.');
            let iscrizione;
            // Primo passo dopo il tocco: Safari chiede il permesso solo durante un gesto dell'utente.
            try { iscrizione = await notifica.registrazione.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: daB64u(chiaveNotifiche) }); }
            catch { throw new Error(Notification.permission === 'denied' ? 'Hai bloccato le notifiche per questa app.' : 'Per ricevere le notifiche consenti la richiesta del telefono e riprova.'); }
            const id = await idIscrizione(iscrizione.endpoint);
            try { await api.salvaNotifiche(id, datiIscrizione(iscrizione)); }
            catch (error) { await iscrizione.unsubscribe().catch(() => {}); throw error; }
            notifica.salvata = id; ricordaNotifiche(true);
            if (gen === generazione) avviso('Riceverai un avviso quando il negozio ti scrive.', 'Notifiche attivate');
        }
    } catch (error) {
        if (gen !== generazione) return;
        if (error.code === 'PERMESSI') avviso('Il negozio non ha ancora attivato le notifiche. Riprova più avanti.');
        else if (error.code) gestisciErrore(error, gen); else avviso(error.message);
    } finally {
        notifica.occupato = false; button.disabled = false;
        if (gen === generazione) mostraNotifiche();
    }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', event => {
    if (event.data?.tipo === 'apriMessaggi') { if (profilo) naviga('messages-screen'); else apriMessaggi = true; }
    if (event.data?.tipo === 'nuovoMessaggio' && profilo) aggiorna(true).catch(() => {});
    if (event.data?.tipo === 'iscrizioneCambiata' && profilo) mostraNotifiche();
});
// Sezione Orari
let letturaStato = 0;
const STATI = {
    attesa: ['Verifica in corso…', ''],
    aperto: ['Aperto ora', 'Il negozio è aperto in questo momento.'],
    chiuso: ['Chiuso', 'Il negozio è chiuso in questo momento.'],
    sconosciuto: ['Stato non disponibile', 'Non riusciamo a sapere se il negozio è aperto. Riprova più tardi.']
};
function mostraStato(stato, controllato) {
    $('stato-negozio').dataset.stato = stato;
    $('stato-titolo').textContent = STATI[stato][0];
    $('stato-dettaglio').textContent = STATI[stato][1] + (controllato ? ' Verificato alle ' + controllato.toLocaleTimeString('it-IT', { hour:'2-digit', minute:'2-digit' }) + '.' : '');
}
async function leggiStato() {
    if (!profilo) return;
    const turno = ++letturaStato, gen = generazione;
    if ($('stato-negozio').dataset.stato === 'attesa') mostraStato('attesa');
    let stato = 'sconosciuto';
    try { stato = interpretaStato(await api.statoNegozio()); } catch { /* Senza regola pubblicata o senza rete: stato non disponibile. */ }
    if (turno === letturaStato && gen === generazione) mostraStato(stato, new Date());
}
// Orari del gestionale, ricordati per mostrarli anche senza rete; in mancanza quelli di riserva di orari.js.
const CHIAVE_ORARI = (document.documentElement.dataset.sessione || 'fidelity') + '.orari';
let orariCloud = (() => { try { return orariDaCloud(JSON.parse(localStorage.getItem(CHIAVE_ORARI))); } catch { return null; } })();
async function leggiOrari() {
    if (!profilo) return;
    const gen = generazione;
    let dato;
    try { dato = await api.orariNegozio(); } catch { return; } // Senza rete o regola: restano gli ultimi orari noti.
    if (gen !== generazione) return;
    orariCloud = orariDaCloud(dato);
    try { if (orariCloud) localStorage.setItem(CHIAVE_ORARI, JSON.stringify(dato)); else localStorage.removeItem(CHIAVE_ORARI); } catch { /* Memoria piena: restano in memoria. */ }
    if (screen === 'orari-screen') renderOrari();
}
function renderOrari() {
    const elenco = orariCloud || orariValidi(orariNegozio), oggi = indiceGiorno(new Date());
    $('orari-mancanti').classList.toggle('hidden', !!elenco); $('tabella-orari').classList.toggle('hidden', !elenco);
    if (!elenco) return;
    $('righe-orari').replaceChildren(...elenco.map((fasce, i) => {
        const riga = document.createElement('tr'), giorno = nodo('th', '', GIORNI[i]); giorno.scope = 'row';
        if (i === oggi) { riga.className = 'oggi'; riga.setAttribute('aria-current', 'date'); }
        const fascia = f => f ? f[0] + '–' + f[1] : '—';
        if (!fasce.length) { const chiuso = nodo('td', 'orari-chiuso', 'Chiuso'); chiuso.colSpan = 2; riga.append(giorno, chiuso); }
        else riga.append(giorno, nodo('td', '', fascia(fasce[0])), nodo('td', '', fasce.slice(1).map(fascia).join(', ') || '—'));
        return riga;
    }));
}
setInterval(() => { if (screen === 'orari-screen' && !document.hidden) leggiStato(); }, 30000);

// Bonus: elenco scritto dalla cassa in clienti/<scheda>/buoni, riletto spesso e ricordato sul telefono per l'uso senza rete.
let buoniDati = null, letturaBuoni = 0, leggendoBuoni = false, wakeLock = null;
function mostraBuoni() {
    if (!profilo) return;
    const { disponibili, riscattati } = elencoBuoni(buoniDati);
    $('bonus-badge').textContent = String(disponibili.length); $('bonus-badge').classList.toggle('hidden', !disponibili.length);
    const totale = disponibili.reduce((somma, b) => somma + b.importo, 0);
    $('avviso-buoni-testo').textContent = (disponibili.length === 1 ? 'Hai 1 bonus da usare: ' : 'Hai ' + disponibili.length + ' bonus da usare: ') + euro(totale);
    $('avviso-buoni').classList.toggle('hidden', !disponibili.length || !tema.aspetto.home.avvisoBonus);
    if (screen !== 'bonus-screen') return;
    $('buoni-vuoto').classList.toggle('hidden', disponibili.length > 0);
    $('buoni-titolo-usati').classList.toggle('hidden', !riscattati.length);
    const scheda = b => {
        const el = nodo('article', 'buono' + (b.riscattato ? ' riscattato' : ''), ''), testa = nodo('div', 'buono-testa', '');
        testa.append(nodo('strong', 'buono-importo', euro(b.riscattato ? (b.iniziale ?? b.importo) : b.importo)), nodo('span', 'buono-stato', b.riscattato ? 'RISCATTATO' : 'DISPONIBILE'));
        el.append(testa);
        if (b.riscattato) el.append(nodo('p', 'buono-data', b.ultimoUso ? 'Riscattato il ' + b.ultimoUso : 'Riscattato'));
        else {
            el.append(nodo('p', 'buono-data', (b.emesso ? 'Emesso il ' + b.emesso : '') + (b.iniziale ? (b.emesso ? ' · ' : '') + 'valore iniziale ' + euro(b.iniziale) : '')));
            el.append(nodo('p', 'buono-codice', b.codice));
            const mostra = nodo('button', 'buono-mostra', 'MOSTRA IN CASSA'); mostra.type = 'button'; mostra.dataset.codice = b.codice; el.append(mostra);
        }
        return el;
    };
    $('buoni-disponibili').replaceChildren(...disponibili.map(scheda));
    $('buoni-riscattati').replaceChildren(...riscattati.map(scheda));
}
async function leggiBuoni() {
    if (!profilo || leggendoBuoni) return;
    const gen = generazione, chiave = scope('buoni'); leggendoBuoni = true; letturaBuoni = Date.now();
    try {
        const dati = await api.buoni(profilo.scheda);
        if (gen !== generazione) return;
        const cambiati = JSON.stringify(dati) !== JSON.stringify(buoniDati);
        buoniDati = dati; try { salvaLocale(chiave, dati); } catch { /* Resta in memoria. */ }
        if (cambiati) { mostraBuoni(); if (!$('buono-cassa').classList.contains('hidden') && !elencoBuoni(dati).disponibili.some(b => b.codice === $('buono-cassa').dataset.codice)) chiudiBuono(); }
    } catch { /* Senza rete restano gli ultimi bonus letti. */ }
    finally { if (gen === generazione) leggendoBuoni = false; }
}
// A tutto schermo per il lettore 2D della cassa: QR grande e dritto su fondo bianco, schermo acceso.
// Contiene esattamente il codice del bonus: la cassa lo legge nel campo «Voucher / Gift Card» come quello stampato.
function mostraInCassa(codice) {
    const b = elencoBuoni(buoniDati).disponibili.find(x => x.codice === codice); if (!b) return;
    const box = $('buono-cassa'); box.dataset.codice = codice;
    $('buono-cassa-importo').textContent = euro(b.importo); $('buono-cassa-codice').textContent = codice;
    try { disegnaQR($('buono-cassa-qr'), codice); } catch { $('buono-cassa-qr').replaceChildren(); }
    box.classList.remove('hidden'); document.body.classList.add('buono-aperto'); adattaCodice();
    history.pushState({ buonoCassa: true }, '');
    navigator.wakeLock?.request('screen').then(l => { wakeLock = l; }).catch(() => {});
}
// Il QR occupa il quadrato più grande che entra nello spazio libero.
function adattaCodice() {
    const box = $('buono-cassa-area'), svg = $('buono-cassa-qr'); if ($('buono-cassa').classList.contains('hidden')) return;
    // Spazio della carta bianca attorno al QR: bordi e riga del codice.
    const carta = getComputedStyle($('buono-cassa-carta')), oriz = parseFloat(carta.paddingLeft) + parseFloat(carta.paddingRight);
    const vert = parseFloat(carta.paddingTop) + parseFloat(carta.paddingBottom) + $('buono-cassa-codice').offsetHeight + 4;
    const { width, height } = box.getBoundingClientRect(), lato = Math.floor(Math.min(width - oriz - 4, height - vert - 4, 440));
    svg.style.width = svg.style.height = lato + 'px';
}
addEventListener('resize', adattaCodice);
function chiudiBuono(daIndietro = false) {
    const box = $('buono-cassa'); if (box.classList.contains('hidden')) return;
    box.classList.add('hidden'); document.body.classList.remove('buono-aperto'); delete box.dataset.codice;
    wakeLock?.release().catch(() => {}); wakeLock = null;
    if (!daIndietro && history.state?.buonoCassa) history.back();
}
$('buoni-disponibili').addEventListener('click', event => { const b = event.target.closest('.buono-mostra'); if (b) mostraInCassa(b.dataset.codice); });
addEventListener('popstate', () => chiudiBuono(true));
function logout() {
    chiudiBuono(); buoniDati = null; letturaBuoni = 0; $('bonus-badge').classList.add('hidden'); $('avviso-buoni').classList.add('hidden');
    $('buoni-disponibili').replaceChildren(); $('buoni-riscattati').replaceChildren();
    // Uscendo, questo telefono smette di ricevere le notifiche di questa tessera.
    if (profilo) ricordaNotifiche(false);
    if (notifica.iscrizione && profilo) { api.togliNotificheUscita(profilo.scheda, notifica.id); notifica.iscrizione.unsubscribe().catch(() => {}); }
    notifica.iscrizione = null; notifica.id = ''; notifica.salvata = ''; $('card-notifiche').classList.add('hidden');
    generazione++; api.esci(); clearTimeout(timer); attesaAccesso = false; polling = false; invio = false;
    rimuoviLocale(SESSION_KEY); ricorda = false; email = ''; profilo = null; bozza = null;
    prefs = {}; letti = new Set(); letturaScritta = 0; letturaTentata = 0; eliminati = new Set(); eliminazioneDisponibile = false; eliminazioneInCorso = false; selezione = false; $('barra-selezione').classList.add('hidden'); if (passoSelezione) { passoSelezione = false; history.back(); }
    foto = null; liberaImmagini(); letturaStato++; mostraStato('attesa'); $('foto-status').classList.add('hidden');
    mostraAvatar('');
    document.querySelectorAll('.modal').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('input:not([type=checkbox]), textarea').forEach(el => { el.value = ''; el.disabled = false; });
    document.querySelectorAll('button').forEach(el => { el.disabled = false; });
    ['user-name','user-punti','user-euro','user-scheda','user-bonus','user-data'].forEach(id => { $(id).textContent = ''; });
    $('barcode').replaceChildren(); $('messages-container').replaceChildren(); $('msg-badge').classList.add('hidden');
    $('sync-status').textContent = ''; naviga('login-screen');
}
function caricaPreferenze() {
    prefs = leggiLocale(scope('preferenze'), {});
    if (!prefs || typeof prefs !== 'object') prefs = {};
    const read = leggiLocale(scope('letti'), []);
    rimuoviLocale(scope('nascosti')); // La vecchia funzione «Nascondi» non esiste più: i messaggi tornano visibili.
    letti = new Set(Array.isArray(read) ? read : []);
    letturaScritta = numero(leggiLocale(scope('lettura'), 0)) || 0; letturaTentata = 0;
    $('setting-hide-name').checked = !!prefs.nascondiNome;
    $('setting-hide-avatar').checked = !!prefs.nascondiAvatar;
    $('setting-custom-name').value = testo(prefs.nomeCustom);
    mostraAvatar(leggiLocale(scope('avatar'), ''));
}
function mostraAvatar(url) {
    const personale = typeof url === 'string' && url.startsWith('data:image/jpeg;base64,');
    for (const el of [document.querySelector('.user-icon'), $('avatar-anteprima')]) {
        el.src = personale ? url : 'icone/user-avatar.svg'; el.classList.toggle('con-foto', personale);
    }
    $('btn-togli-avatar').classList.toggle('hidden', !personale);
}
// Elementi facoltativi della Home: il codice della tessera resta sempre.
function mostraVociHome() {
    const home = tema.aspetto.home;
    $('riga-euro').classList.toggle('hidden', !home.euro);
    $('riga-punti').classList.toggle('hidden', !home.punti);
    $('riga-data').classList.toggle('hidden', !home.data);
    document.querySelector('.info-card').classList.toggle('hidden', !home.punti && !home.data);
    $('riga-promo').classList.toggle('hidden', !home.promo);
}
function dashboard() {
    $('user-name').textContent = prefs.nascondiNome ? 'La tua Fidelity Card' : testo(prefs.nomeCustom) || testo(profilo.nome) || 'Cliente';
    $('user-saluto').classList.toggle('hidden', !!prefs.nascondiNome);
    document.querySelector('.user-icon').classList.toggle('hidden', !!prefs.nascondiAvatar);
    $('user-punti').textContent = (numero(profilo.punti) ?? 0).toLocaleString('it-IT');
    const bonus = numero(profilo.bonus);
    $('user-euro').textContent = bonus === null ? 'Da verificare in negozio' : bonus.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' });
    $('user-bonus').textContent = ultimiPunti(profilo.messaggi).toLocaleString('it-IT');
    $('user-data').textContent = dataItaliana(profilo.dataUltimaOperazione) || '—';
    $('user-scheda').textContent = profilo.scheda;
    mostraVociHome();
    try { globalThis.JsBarcode($('barcode'), profilo.scheda, { format: 'CODE128', displayValue: false, width: 2, height: 65, margin: 10 }); }
    catch { $('barcode').replaceChildren(); }
    aggiornaBadge();
}
const messaggiVisibili = () => messaggi(profilo.messaggi).filter(m => !eliminati.has(m.id));
function aggiornaBadge() {
    if (!profilo) return;
    const all = messaggiVisibili();
    if (screen === 'messages-screen') {
        all.forEach(m => letti.add(m.id));
        try { salvaLocale(scope('letti'), [...letti]); } catch { /* Lettura valida anche senza memoria locale. */ }
        if (!document.hidden) segnalaLettura(all);
    }
    const n = all.filter(m => m.mittente !== 'cliente' && !letti.has(m.id)).length;
    $('msg-badge').textContent = String(n); $('msg-badge').classList.toggle('hidden', n === 0);
}
// Doppia spunta nel gestionale: scrive solo valori più alti dell'ultimo scritto. Nessun avviso al cliente:
// se la regola non è pubblicata o manca la rete si riprova solo quando arriva un messaggio più nuovo.
let letturaScritta = 0, letturaTentata = 0;
function segnalaLettura(elenco) {
    const valore = oraUltimaLettura(elenco);
    if (!valore || valore <= letturaScritta || valore <= letturaTentata) return;
    letturaTentata = valore;
    const gen = generazione, chiave = scope('lettura');
    api.segnaLettura(profilo.scheda, valore).then(() => {
        if (gen !== generazione) return;
        letturaScritta = Math.max(letturaScritta, valore);
        try { salvaLocale(chiave, letturaScritta); } catch { /* Resta in memoria. */ }
    }).catch(() => { /* Funziona come prima: nessuna doppia spunta. */ });
}
// ✓ inviato, ✓✓ letto dal negozio (come su WhatsApp).
function iconaSpunta(stato) {
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', stato === 'letto' ? '0 0 22 14' : '0 0 16 14'); svg.setAttribute('class', 'spunta ' + stato);
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', stato === 'letto' ? 'Letto dal negozio' : 'Inviato');
    for (const d of stato === 'letto' ? ['M1.5 7.5l3.5 3.5L12.5 3', 'M9 11L16.5 3.5'] : ['M2 7.5l3.5 3.5L14 3']) {
        const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); svg.append(p);
    }
    return svg;
}
function nodo(tag, classe, value) {
    const el = document.createElement(tag); el.className = classe; el.textContent = testo(value); return el;
}
// Chat come su WhatsApp: si apre sull'ultimo messaggio; chi è già in fondo vede subito anche quelli nuovi.
// seguiFondo resta attivo finché il cliente non tocca o scorre: le immagini che finiscono di caricarsi non lo spostano.
let seguiFondo = false;
const vicinoAlFondo = () => innerHeight + scrollY >= document.documentElement.scrollHeight - 120;
function vaiInFondo() { seguiFondo = true; scrollTo(0, document.documentElement.scrollHeight); }
for (const tipo of ['touchstart', 'wheel', 'keydown']) addEventListener(tipo, () => { seguiFondo = false; }, { passive: true });
$('messages-container').addEventListener('load', () => { if (seguiFondo && screen === 'messages-screen') vaiInFondo(); }, true);
// Messaggi App del gestionale (formato «scheda»): testo breve scelto dal negozio, poi saldo, movimenti e bonus.
// Vale per gli acquisti e i movimenti (tipo «transazione») e per «Invia saldo» (tipo «chat»); i messaggi vecchi restano come prima.
const puntiIt = n => n.toLocaleString('it-IT', { maximumFractionDigits: 2 });
const euroIt = n => '€ ' + n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function schedaPunti(m, bubble) {
    if (testo(m.testo).trim()) bubble.append(nodo('p', 'chat-text', m.testo));
    const saldo = numero(m.saldo_punti), caricati = numero(m.punti_caricati), usati = numero(m.punti_scaricati), bonus = numero(m.bonus);
    if (saldo !== null) {
        const riga = nodo('div', 'scheda-saldo', '');
        riga.append(nodo('span', 'scheda-etichetta', m.tipo === 'transazione' ? 'Nuovo saldo' : 'Saldo punti'), nodo('strong', 'scheda-punti', '⭐ ' + puntiIt(saldo) + ' punti'));
        bubble.append(riga);
    }
    if (m.tipo === 'transazione') {
        if (caricati > 0) bubble.append(nodo('p', 'msg-row', 'Punti caricati: +' + puntiIt(caricati)));
        if (usati > 0) bubble.append(nodo('p', 'msg-row', 'Punti utilizzati: −' + puntiIt(usati)));
    }
    if (bonus > 0) { bubble.classList.add('con-bonus'); bubble.append(nodo('div', 'scheda-bonus', '🎁 Bonus disponibile: ' + euroIt(bonus))); }
}
function renderMessaggi(fondo = false) {
    const container = $('messages-container');
    const restaInFondo = fondo || (screen === 'messages-screen' && (seguiFondo || vicinoAlFondo()));
    liberaImmagini();
    const selected = new Set([...container.querySelectorAll('input:checked')].map(el => el.value));
    container.replaceChildren(); container.classList.toggle('selection-mode', selezione);
    const all = messaggiVisibili();
    if (!all.length) container.append(nodo('p', 'empty-messages', 'Nessun messaggio visibile.'));
    for (const m of all) {
        const wrapper = nodo('article','msg-wrapper','');
        const check = document.createElement('input'); check.type = 'checkbox'; check.className = 'msg-checkbox'; check.value = m.id;
        check.checked = selected.has(m.id); check.setAttribute('aria-label','Seleziona messaggio'); wrapper.append(check);
        const bubble = nodo('div', m.tipo === 'chat' ? 'msg-bubble-chat ' + (m.mittente === 'cliente' ? 'cliente' : 'negozio') : 'msg-bubble-chat negozio', '');
        if (m.formato === 'scheda' && (m.tipo === 'transazione' || (m.tipo === 'chat' && m.mittente !== 'cliente'))) schedaPunti(m, bubble);
        else if (m.tipo === 'chat') {
            bubble.append(nodo('p','chat-text',m.testo));
            const url = immagineSicura(m.immagineUrl);
            if (url) {
                const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
                const img = document.createElement('img'); img.src = url; img.alt = 'Immagine allegata'; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
                a.append(img); bubble.append(a);
            }
            if (m.immagineStorage) {
                const button = nodo('button','icon-btn-small','Mostra foto');
                button.addEventListener('click', async () => {
                    const gen = generazione; button.disabled = true;
                    try {
                        const blob = await api.leggiFoto(m.immagineStorage);
                        if (gen !== generazione || !button.isConnected) return;
                        const src = URL.createObjectURL(blob); immaginiAperte.add(src);
                        const img = document.createElement('img'); img.src = src; img.alt = 'Foto protetta';
                        button.replaceWith(img);
                    } catch (error) { if (gen === generazione && button.isConnected) { button.disabled = false; avviso(error.message); } }
                });
                bubble.append(button);
            }
        } else {
            // FIDELITY_TEMPLATE_VENDITA_SOLO_DUE_V1:
            // Mostra il testo completo del template vendita SENZA ripetere il riepilogo.
            // I dati numerici originali restano nell'archivio e alimentano Ultimi punti caricati.
            if (m.tipo === 'transazione' && typeof m.testo === 'string' && m.testo.trim()) {
                bubble.append(nodo('strong','msg-header','Riepilogo acquisto'));
                bubble.append(nodo('p','chat-text',m.testo));
            } else {
                bubble.append(nodo('strong','msg-header','Movimento punti'));
                for (const [campo,label] of Object.entries({saldo_iniziale:'Saldo iniziale',punti_caricati:'Punti caricati',punti_scaricati:'Punti utilizzati',saldo_punti:'Saldo punti',bonus:'Bonus'})) {
                    if (m[campo] != null) bubble.append(nodo('p','msg-row', label + ': ' + testo(m[campo])));
                }
                if (m.testo) bubble.append(nodo('p','chat-text',m.testo));
            }
        }
        const footer = nodo('small','chat-footer',testo(m.data) + ' ' + testo(m.ora));
        const stato = spunta(m, profilo.letturaNegozio);
        if (stato) footer.append(iconaSpunta(stato));
        bubble.append(footer);
        wrapper.append(bubble); container.append(wrapper);
    }
    aggiornaSelezione();
    if (restaInFondo && screen === 'messages-screen') vaiInFondo();
}
function aggiornaSelezione() {
    const caselle = [...$('messages-container').querySelectorAll('.msg-checkbox')], scelte = caselle.filter(el => el.checked).length;
    // Come su WhatsApp: tolto l'ultimo messaggio scelto, la selezione si chiude.
    if (selezione && !scelte && !eliminazioneInCorso) selezione = false;
    if (!selezione) caselle.forEach(el => { el.checked = false; });
    $('messages-container').classList.toggle('selection-mode', selezione);
    for (const el of caselle) {
        const wrapper = el.closest('.msg-wrapper');
        wrapper.classList.toggle('selezionato', selezione && el.checked);
        if (selezione) wrapper.setAttribute('aria-selected', String(el.checked)); else wrapper.removeAttribute('aria-selected');
    }
    const tutti = $('btn-select-all-msg'), elimina = $('btn-elimina-msg');
    $('barra-selezione').classList.toggle('hidden', !selezione);
    $('conteggio-selezione').textContent = String(scelte);
    tutti.textContent = caselle.length && scelte === caselle.length ? 'Deseleziona tutti' : 'Seleziona tutti';
    tutti.disabled = eliminazioneInCorso || !caselle.length; elimina.disabled = eliminazioneInCorso || !scelte;
    elimina.setAttribute('aria-label', eliminazioneInCorso ? 'Eliminazione in corso' : 'Elimina ' + (scelte === 1 ? '1 messaggio' : scelte + ' messaggi'));
    // Il tasto Indietro del telefono chiude la selezione: finita la selezione si toglie il passo aggiunto alla cronologia.
    // history.back() è asincrono: la variabile evita un secondo passo indietro, che chiuderebbe l'app.
    if (!selezione && passoSelezione) { passoSelezione = false; history.back(); }
}
let passoSelezione = false;
function scegliMessaggio(wrapper) {
    const casella = wrapper?.querySelector('.msg-checkbox'); if (!casella) return;
    if (!selezione) { selezione = true; if (!passoSelezione) { passoSelezione = true; history.pushState({ selezioneMessaggi:true }, ''); } }
    casella.checked = !casella.checked; aggiornaSelezione();
}
function annullaSelezione() { if (!selezione || eliminazioneInCorso) return; selezione = false; aggiornaSelezione(); }
// FIDELITY_ELIMINA_CLIENTE_SYNC_V1: conferma e sincronizzazione tra dispositivi.
function aggiornaEliminati(next) {
    eliminati = new Set(Object.entries(next?.messaggiEliminati ?? {})
        .filter(([, value]) => value === true).map(([id]) => id));
    eliminazioneDisponibile = !!next?.eliminazioneDisponibile;
}
function eliminaSelezionati() {
    if (!profilo || eliminazioneInCorso) return;
    const ids = [...$('messages-container').querySelectorAll('input:checked')]
        .map(el => el.value).filter(id => Object.hasOwn(profilo.messaggi || {}, id) && !eliminati.has(id));
    if (!ids.length) { avviso('Seleziona almeno un messaggio da eliminare.'); return; }
    // Scritti dal cliente: si cancellano davvero, anche dal gestionale. Del negozio: nascosti solo al cliente.
    const proprio = id => { const m = profilo.messaggi[id]; return m?.tipo === 'chat' && m.mittente === 'cliente' && m.autoreUid === api.uid; };
    const miei = ids.filter(proprio), altri = ids.filter(id => !proprio(id));
    if (altri.length && !eliminazioneDisponibile) {
        avviso('Eliminazione sincronizzata non ancora attiva. Occorre pubblicare le regole Firebase delle preferenze cliente.');
        return;
    }
    const quanti = ids.length === 1 ? '1 messaggio' : ids.length + ' messaggi';
    $('confirm-message').textContent = !altri.length
        ? 'Eliminare ' + quanti + '? ' + (ids.length === 1 ? 'Sparirà' : 'Spariranno') + ' anche dalla chat del negozio, su tutti i dispositivi.'
        : miei.length
            ? 'Eliminare ' + quanti + ' su TUTTI i dispositivi? Quelli scritti da te spariranno anche dalla chat del negozio; quelli del negozio restano nel suo storico, come i movimenti Fidelity.'
            : 'Eliminare ' + quanti + ' dalla tua conversazione su TUTTI i dispositivi? Lo storico del negozio e i movimenti Fidelity saranno conservati.';
    $('confirm-modal').classList.add('active');
    const gen = generazione, scheda = profilo.scheda;
    $('btn-confirm-action').onclick = async () => {
        if (gen !== generazione || eliminazioneInCorso || !profilo || profilo.scheda !== scheda) return;
        eliminazioneInCorso = true;
        $('btn-confirm-action').disabled = true;
        aggiornaSelezione();
        try {
            const nascosti = [...altri];
            try { for (let i = 0; i < miei.length; i += 100) await api.cancellaMessaggi(miei.slice(i, i + 100)); }
            catch (error) {
                // Regole del negozio non ancora aggiornate: come prima, si nascondono solo al cliente.
                if (error.code !== 'PERMESSI' || !eliminazioneDisponibile) throw error;
                nascosti.push(...miei);
            }
            for (let i = 0; i < nascosti.length; i += 100) await api.eliminaMessaggi(nascosti.slice(i, i + 100));
            const fresh = await api.profilo();
            if (gen !== generazione || fresh.scheda !== scheda) return;
            profilo = fresh; aggiornaEliminati(fresh);
            selezione = false; $('confirm-modal').classList.remove('active');
            renderMessaggi(); aggiornaBadge();
        } catch (error) {
            if (gen !== generazione) return;
            // Anche se una scrittura ha avuto successo prima dell'errore, sincronizza lo stato reale.
            try {
                const fresh = await api.profilo();
                if (gen === generazione && fresh.scheda === scheda) {
                    profilo = fresh; aggiornaEliminati(fresh); renderMessaggi(); aggiornaBadge();
                }
            } catch { /* Mantiene l'errore originale e i messaggi leggibili. */ }
            $('confirm-modal').classList.remove('active');
            avviso(error.code === 'PERMESSI'
                ? 'Eliminazione non autorizzata: controlla le regole Firebase delle preferenze cliente.'
                : 'Eliminazione non completata. Controlla la conversazione prima di riprovare.');
        } finally {
            if (gen === generazione) {
                eliminazioneInCorso = false;
                $('btn-confirm-action').disabled = false;
                aggiornaSelezione();
            }
        }
    };
}
function pianifica() { clearTimeout(timer); timer = setTimeout(aggiorna, Math.min(60000, INTERVALLO_CONTROLLO * 2 ** errori)); }
async function invariato() {
    const r = await api.controlla(profilo.scheda);
    const impronta = (punti, data, ids, lettura) => JSON.stringify([punti, data, [...ids].sort(), lettura ?? null]);
    return Boolean(profilo) && impronta(r.punti, r.dataUltimaOperazione, r.idMessaggi, r.letturaNegozio) ===
        impronta(profilo.punti, profilo.dataUltimaOperazione, Object.keys(profilo.messaggi ?? {}), profilo.letturaNegozio);
}
async function aggiorna(completo = false) {
    if (!profilo || polling) return;
    if (document.hidden) { pianifica(); return; }
    polling = true; const gen = generazione;
    if (screen === 'bonus-screen' || Date.now() - letturaBuoni > 60000) leggiBuoni();
    try {
        if (!completo && Date.now() - ultimaLettura < INTERVALLO_COMPLETO) {
            const uguale = await invariato();
            if (gen !== generazione) return;
            if (uguale) { $('sync-status').textContent = ''; errori = 0; return; }
        }
        const next = await api.profilo();
        if (gen !== generazione) return;
        ultimaLettura = Date.now();
        if (next.scheda !== profilo.scheda) { logout(); erroreLogin('Associazione tessera aggiornata. Accedi nuovamente.'); return; }
        const changed = JSON.stringify(profilo.messaggi) !== JSON.stringify(next.messaggi) ||
            JSON.stringify(profilo.messaggiEliminati) !== JSON.stringify(next.messaggiEliminati) ||
            JSON.stringify(profilo.letturaNegozio ?? null) !== JSON.stringify(next.letturaNegozio ?? null);
        profilo = next; aggiornaEliminati(next); dashboard(); if (changed && screen === 'messages-screen' && !eliminazioneInCorso) renderMessaggi();
        $('sync-status').textContent = ''; errori = 0;
    } catch (error) {
        if (gen !== generazione) return;
        if (['SESSIONE','ASSOCIAZIONE','PERMESSI'].includes(error.code)) { gestisciErrore(error,gen); return; }
        errori++; $('sync-status').textContent = 'Dati non aggiornati: collegamento non disponibile. Nuovo tentativo automatico.';
    } finally { if (gen === generazione) { polling = false; if (profilo) pianifica(); } }
}
function riprovaAccesso() {
    if (!attesaAccesso || document.hidden) return; // Al ritorno in primo piano riparte da visibilitychange.
    const saved = leggiLocale(SESSION_KEY,null);
    if (saved) login(saved); else attesaAccesso = false;
}
async function login(saved) {
    const gen = ++generazione; clearTimeout(timer); attesaAccesso = false; $('btn-login').disabled = true; erroreLogin();
    try {
        // Telefono o email: il telefono diventa l'indirizzo interno <numero>@telefono.invalid creato dal gestionale.
        const scritto = $('login-email').value.trim(), accesso = saved ? null : accessoDaTesto(scritto);
        email = saved?.email || accesso?.email || '';
        ricorda = saved ? true : $('remember-me').checked;
        if (saved) await api.ripristina(saved);
        else {
            if (!scritto || !$('login-password').value) throw new Error('Inserisci telefono (o email) e password.');
            if (!accesso) throw new Error('Numero di telefono o email non validi.');
            if (!ricorda) rimuoviLocale(SESSION_KEY);
            await api.accedi(email, $('login-password').value);
        }
        const result = await api.profilo(); if (gen !== generazione) return;
        ultimaLettura = Date.now(); profilo = result; aggiornaEliminati(result); caricaPreferenze(); $('login-password').value = ''; dashboard(); naviga(tema.aspetto.avvio); errori = 0; pianifica();
        if (apriMessaggi) { apriMessaggi = false; history.replaceState(history.state, '', location.pathname + location.search); naviga('messages-screen'); }
        mostraNotifiche();
        buoniDati = leggiLocale(scope('buoni'), null); mostraBuoni(); leggiBuoni();
    } catch (error) {
        if (gen !== generazione) return;
        if (saved && ERRORI_TEMPORANEI.has(error.code)) {
            api.esci(); ricorda = false; email = ''; attesaAccesso = true;
            erroreLogin(error.message + ' L’accesso resta salvato: nuovo tentativo automatico.');
            timer = setTimeout(riprovaAccesso, Math.min(60000, 5000 * 2 ** errori++));
        } else { logout(); erroreLogin(error.message || 'Accesso non riuscito.'); }
    }
    finally { if (gen === generazione) $('btn-login').disabled = false; }
}
async function invia() {
    if (!profilo || invio) return;
    const input = $('chat-text-input'), message = input.value.trim() || (foto ? 'Foto allegata (protetta)' : ''); if (!message) return;
    if (message.length > 2000) { avviso('Massimo 2000 caratteri per messaggio.'); return; }
    invio = true; input.disabled = true; document.querySelector('.chat-send-btn').disabled = true;
    document.querySelector('[data-action=foto]').disabled = true; $('foto-status').disabled = true;
    const gen = generazione;
    if (!bozza || bozza.payload.testo !== message || bozza.foto !== foto) {
        const date = new Date(); bozza = { id: crypto.randomUUID(), foto, payload: { tipo:'chat', mittente:'cliente', autoreUid:api.uid,
            testo:message, data:date.toLocaleDateString('it-IT'), ora:date.toLocaleTimeString('it-IT'), timestamp:date.getTime() } };
        if (foto) bozza.payload.immagineStorage = foto.path;
    }
    try {
        if (foto && !foto.caricata) {
            const current = foto; await api.caricaFoto(current.path,current.blob);
            if (gen !== generazione) return;
            current.caricata = true;
        }
        await api.invia(bozza.id, bozza.payload); if (gen !== generazione) return;
        profilo.messaggi = { ...profilo.messaggi, [bozza.id]:bozza.payload }; bozza = null; input.value = ''; input.style.height = 'auto';
        foto = null; $('foto-status').classList.add('hidden');
        renderMessaggi(true); aggiornaBadge();
    } catch (error) { gestisciErrore(error,gen); }
    finally { if (gen === generazione) {
        invio = false; input.disabled = false; document.querySelector('.chat-send-btn').disabled = false;
        document.querySelector('[data-action=foto]').disabled = false; $('foto-status').disabled = false;
    } }
}
const actions = {
    login: () => login(), logout, invia,
    annullaSelezione, elimina: eliminaSelezionati,
    selezionaTutti: () => {
        const caselle = [...$('messages-container').querySelectorAll('.msg-checkbox')], attiva = caselle.some(el => !el.checked);
        caselle.forEach(el => { el.checked = attiva; }); aggiornaSelezione();
    },
    salvaPreferenze: () => {
        const next = { nascondiNome:$('setting-hide-name').checked,nascondiAvatar:$('setting-hide-avatar').checked,nomeCustom:$('setting-custom-name').value.trim().slice(0,80) };
        try { salvaLocale(scope('preferenze'),next); prefs = next; dashboard(); avviso('Preferenze salvate.'); } catch { avviso('Impossibile salvare le preferenze.'); }
    },
    password: async () => {
        const gen = generazione, button = document.querySelector('[data-action=password]'); button.disabled = true;
        try { await api.cambiaPassword(email,$('old-pwd').value,$('new-pwd').value); if (gen !== generazione) return;
            $('old-pwd').value = ''; $('new-pwd').value = ''; avviso('Password aggiornata.');
        } catch (error) { gestisciErrore(error,gen); } finally { if (gen === generazione) button.disabled = false; }
    },
    recupera: async () => {
        const scritto = $('login-email').value.trim(), accesso = accessoDaTesto(scritto);
        if (!scritto) { erroreLogin('Inserisci prima il tuo telefono o la tua email.'); return; }
        if (!accesso) { erroreLogin('Numero di telefono o email non validi.'); return; }
        // Account col telefono: nessuna email a cui mandare il link, la nuova password la imposta il negozio.
        if (accesso.telefono) { erroreLogin(); avviso('Per una nuova password rivolgiti al negozio.', 'Password dimenticata'); return; }
        const button = document.querySelector('[data-action=recupera]'), gen = generazione; button.disabled = true;
        try { await api.recuperaPassword(accesso.email); if (gen === generazione) avviso('Se l’indirizzo è registrato, riceverai le istruzioni per reimpostare la password.'); }
        catch (error) { if (gen === generazione) erroreLogin(error.message); } finally { button.disabled = false; }
    },
    notifiche: cambiaNotifiche,
    scegliAvatar: () => $('avatar-input').click(),
    togliAvatar: () => { rimuoviLocale(scope('avatar')); mostraAvatar(''); },
    foto: () => $('chat-image-input').click(),
    chiudiBuono: () => chiudiBuono(),
    apriBonus: () => naviga('bonus-screen'),
    rimuoviFoto: () => { if (!invio) { foto = null; bozza = null; $('foto-status').classList.add('hidden'); } }
};
document.addEventListener('click', event => {
    const el = event.target.closest('[data-action],[data-screen],[data-close]'); if (!el) return;
    if (el.dataset.close) $(el.dataset.close).classList.remove('active');
    else if (el.dataset.screen) naviga(el.dataset.screen);
    else actions[el.dataset.action]?.();
});
$('login-password').addEventListener('keydown', event => { if (event.key === 'Enter' && !$('btn-login').disabled) login(); });
$('chat-text-input').addEventListener('input', event => { event.target.style.height = 'auto'; event.target.style.height = event.target.scrollHeight + 'px'; });
$('chat-image-input').addEventListener('change', async event => {
    const file = event.target.files[0]; event.target.value = ''; if (!file || !profilo || invio) return;
    const gen = generazione; invio = true; document.querySelector('.chat-send-btn').disabled = true;
    try {
        const blob = await preparaFoto(file); if (gen !== generazione) return;
        foto = { blob, path:'allegati_fidelity/' + api.uid + '/' + crypto.randomUUID() + '.jpg', caricata:false };
        bozza = null; $('foto-status').textContent = 'Foto pronta: premi invia · Rimuovi foto'; $('foto-status').classList.remove('hidden');
    } catch (error) { if (gen === generazione) avviso(error.message); }
    finally { if (gen === generazione) { invio = false; document.querySelector('.chat-send-btn').disabled = false; } }
});
// L'immagine resta su questo dispositivo, legata all'account: non viene inviata al negozio.
$('avatar-input').addEventListener('change', async event => {
    const file = event.target.files[0]; event.target.value = ''; if (!file || !profilo) return;
    const gen = generazione;
    try {
        const url = await preparaAvatar(file); if (gen !== generazione) return;
        try {
            salvaLocale(scope('avatar'), url);
            if (prefs.nascondiAvatar) { const next = { ...prefs, nascondiAvatar:false }; salvaLocale(scope('preferenze'), next); prefs = next; $('setting-hide-avatar').checked = false; dashboard(); }
        } catch { throw new Error('Impossibile salvare l’immagine: memoria del telefono non disponibile.'); }
        mostraAvatar(url);
    } catch (error) { if (gen === generazione) avviso(error.message); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (profilo && screen === 'messages-screen') aggiornaBadge(); if (profilo && screen === 'orari-screen') { leggiStato(); leggiOrari(); } if (profilo) { aggiorna(true); mostraNotifiche(); } else riprovaAccesso(); });
window.addEventListener('online', riprovaAccesso);
document.addEventListener('keydown', event => {
    if (['Enter',' '].includes(event.key) && event.target.matches('[data-screen]')) { event.preventDefault(); naviga(event.target.dataset.screen); }
});
// Swipe tra le pagine: il contenuto segue il dito. La CSS touch-action lascia al browser il solo scorrimento verticale.
const PAGINE = ['dashboard-screen','bonus-screen','orari-screen','messages-screen','settings-screen'];
const menoMovimento = matchMedia('(prefers-reduced-motion: reduce)');
// Si muovono intestazione e contenuto, non la schermata: la barra per scrivere è fissa e deve restare ferma.
const partiPagina = () => [...document.querySelectorAll('.screen.active > header, .screen.active > main')];
const anima = da => { if (!menoMovimento.matches) partiPagina().forEach(el => el.animate([{ transform:'translateX(' + da + 'px)' },{ transform:'none' }],{ duration:240,easing:'cubic-bezier(.2,.8,.2,1)' })); };
let gesto = null;
function spostaPagina(px) { partiPagina().forEach(el => { el.style.transform = px ? 'translateX(' + px + 'px)' : ''; }); }
function fineGesto(event, annullato) {
    if (!gesto || event.pointerId !== gesto.id) return;
    const { dx, inizio, orizzontale } = gesto; gesto = null;
    if (!orizzontale) return;
    spostaPagina(0);
    const prossima = PAGINE[PAGINE.indexOf(screen) + (dx < 0 ? 1 : -1)], veloce = Math.abs(dx) > 40 && Math.abs(dx) / (event.timeStamp - inizio) > 0.5;
    if (!annullato && profilo && prossima && (veloce || Math.abs(dx) > Math.min(120, innerWidth * 0.28))) {
        naviga(prossima); anima(dx < 0 ? innerWidth * 0.6 : innerWidth * -0.6);
    } else anima(prossima ? dx : dx / 4);
}
document.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse') return;
    if (!event.isPrimary) { if (gesto?.orizzontale) spostaPagina(0); gesto = null; return; }
    if (!profilo || selezione || document.querySelector('.modal.active') || event.target.closest('input,textarea,.bottom-nav,.chat-input-container,#aggiornamento,#barra-selezione')) return;
    gesto = { id:event.pointerId, x:event.clientX, y:event.clientY, dx:0, inizio:event.timeStamp, orizzontale:false };
});
document.addEventListener('pointermove', event => {
    if (!gesto || event.pointerId !== gesto.id) return;
    const dx = event.clientX - gesto.x, dy = event.clientY - gesto.y;
    if (!gesto.orizzontale) {
        if (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx)) { gesto = null; return; }
        if (Math.abs(dx) < 12) return;
        gesto.orizzontale = true;
    }
    gesto.dx = dx;
    const esiste = PAGINE[PAGINE.indexOf(screen) + (dx < 0 ? 1 : -1)];
    if (!menoMovimento.matches) spostaPagina(esiste ? dx : dx / 4); // Ai due estremi oppone resistenza.
});
document.addEventListener('pointerup', event => fineGesto(event, false));
document.addEventListener('pointercancel', event => fineGesto(event, true));
$('messages-container').addEventListener('change', aggiornaSelezione);
// Selezione dei messaggi come su WhatsApp: pressione lunga per iniziare, poi un tocco aggiunge o toglie.
const PRESSIONE_LUNGA = 450;
let pressione = null, ignoraClic = false;
const fermaPressione = () => { if (pressione) clearTimeout(pressione.timer); pressione = null; };
$('messages-container').addEventListener('pointerdown', event => {
    fermaPressione();
    const wrapper = event.target.closest('.msg-wrapper');
    if (!wrapper || selezione || eliminazioneInCorso || event.button > 0 || !event.isPrimary) return;
    pressione = { id:event.pointerId, x:event.clientX, y:event.clientY, timer:setTimeout(() => {
        pressione = null; ignoraClic = true;
        if (gesto?.orizzontale) spostaPagina(0);
        gesto = null; // Non è uno scorrimento tra le pagine.
        navigator.vibrate?.(25);
        scegliMessaggio(wrapper);
    }, PRESSIONE_LUNGA) };
});
document.addEventListener('pointermove', event => {
    if (pressione && event.pointerId === pressione.id && Math.hypot(event.clientX - pressione.x, event.clientY - pressione.y) > 10) fermaPressione();
});
for (const tipo of ['pointerup','pointercancel']) document.addEventListener(tipo, fermaPressione);
addEventListener('scroll', fermaPressione, { passive:true });
$('messages-container').addEventListener('click', event => {
    if (ignoraClic) { ignoraClic = false; event.preventDefault(); event.stopPropagation(); return; }
    if (!selezione) return;
    const wrapper = event.target.closest('.msg-wrapper'); if (!wrapper) return;
    event.preventDefault(); event.stopPropagation(); // In selezione un tocco non apre foto o collegamenti.
    if (!eliminazioneInCorso) scegliMessaggio(wrapper);
}, true);
addEventListener('popstate', () => { passoSelezione = false; if (selezione && !eliminazioneInCorso) { selezione = false; aggiornaSelezione(); } });
// Safari su iPhone ignora user-scalable: blocca qui il pizzico per ingrandire.
document.addEventListener('gesturestart', event => event.preventDefault());
// Come in un'app: niente menu del tocco prolungato né trascinamento di immagini, tranne nei campi di testo.
const campoTesto = el => el instanceof Element && !!el.closest('input,textarea,[contenteditable=true]');
document.addEventListener('contextmenu', event => { if (!campoTesto(event.target)) event.preventDefault(); });
document.addEventListener('dragstart', event => { if (!campoTesto(event.target)) event.preventDefault(); });

// Colore dell'app: vale per questo dispositivo, si applica subito e resta anche dopo l'uscita.
const tema = globalThis.FidelityTema;
for (const [id, nome] of Object.entries(tema.elenco)) {
    const button = nodo('button', 'tema', ''), campione = nodo('span', 'tema-campione', '');
    button.type = 'button'; button.dataset.tema = id; button.setAttribute('aria-pressed', String(tema.attuale === id));
    button.append(campione, nodo('span', 'tema-nome', nome));
    button.addEventListener('click', () => {
        const salvato = tema.scegli(id);
        document.querySelectorAll('.tema').forEach(el => el.setAttribute('aria-pressed', String(el === button)));
        if (!salvato) avviso('Colore applicato, ma non è stato possibile salvarlo su questo dispositivo.');
    });
    $('scelta-tema').append(button);
}
// Stile, dimensione del testo, pagina iniziale ed elementi della Home: anche questi valgono per il dispositivo.
function mostraAspetto() {
    const aspetto = tema.aspetto;
    for (const [id, campo] of [['scelta-stile', 'stile'], ['scelta-testo', 'testo'], ['scelta-avvio', 'avvio']])
        $(id).querySelectorAll('button').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.valore === aspetto[campo])));
    $('scelta-home').querySelectorAll('input[data-voce]').forEach(el => { el.checked = aspetto.home[el.dataset.voce]; });
}
function cambiaAspetto(campo, valore) {
    if (!tema.imposta(campo, valore)) avviso('Scelta applicata, ma non è stato possibile salvarla su questo dispositivo.');
    mostraAspetto();
    if (profilo) { mostraVociHome(); mostraBuoni(); }
}
for (const [id, campo] of [['scelta-stile', 'stile'], ['scelta-testo', 'testo'], ['scelta-avvio', 'avvio']])
    $(id).addEventListener('click', event => { const b = event.target.closest('button[data-valore]'); if (b) cambiaAspetto(campo, b.dataset.valore); });
$('scelta-home').addEventListener('change', event => { const el = event.target.closest('input[data-voce]'); if (el) cambiaAspetto('home', { [el.dataset.voce]: el.checked }); });
mostraAspetto();

// Il vecchio salvataggio conteneva password e profili completi: non può autorizzare un accesso.
async function rimuoviArchivioLegacy() {
    await new Promise((resolve,reject) => {
        const req = indexedDB.open('FidelityAppDB',1);
        req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('appData')) req.result.createObjectStore('appData'); };
        req.onerror = () => reject(new Error('Memoria locale non disponibile.'));
        req.onblocked = () => reject(new Error('Chiudi le altre schede della vecchia app e riapri.'));
        req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('appData')) { db.close(); resolve(); return; }
            const tx = db.transaction('appData','readwrite'); tx.objectStore('appData').clear();
            tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); reject(new Error('Impossibile rimuovere il vecchio accesso.')); };
        };
    });
}
document.querySelector('[data-action=foto]').classList.toggle('hidden', !fotoAttive);
// Pulizia in secondo piano: se la memoria locale non è disponibile l'accesso resta possibile e si riprova al prossimo avvio.
rimuoviArchivioLegacy().catch(() => {});
// Avviso di nuova versione. Il controllo parte all'apertura e quando l'app torna in primo piano.
async function seguiAggiornamenti() {
    const sw = navigator.serviceWorker, registrazione = await sw.register('./service-worker.js');
    let conVersione = !!sw.controller, richiesto = false, rimandato = false, controllo = Date.now();
    const mostra = () => {
        if (rimandato) return;
        $('aggiornamento-testo').textContent = 'È pronta una nuova versione dell’app.';
        $('btn-aggiorna').textContent = 'Aggiorna ora'; $('aggiornamento').classList.remove('hidden');
    };
    // Alla prima installazione non c'è una versione precedente: nessun avviso.
    const verifica = () => { if (registrazione.waiting && sw.controller) mostra(); };
    const segui = worker => worker?.addEventListener('statechange', () => { if (worker.state === 'installed') verifica(); });
    registrazione.addEventListener('updatefound', () => segui(registrazione.installing));
    segui(registrazione.installing); verifica();
    sw.addEventListener('controllerchange', () => {
        if (richiesto) location.reload();
        else if (conVersione) mostra(); // Aggiornata da un'altra finestra: qui si ricarica solo su richiesta.
        conVersione = true;
    });
    $('btn-aggiorna-dopo').addEventListener('click', () => { rimandato = true; $('aggiornamento').classList.add('hidden'); });
    $('btn-aggiorna').addEventListener('click', () => {
        const button = $('btn-aggiorna');
        if (invio) { $('aggiornamento-testo').textContent = 'Invio del messaggio in corso: riprova tra un momento.'; return; }
        const perdite = [];
        if ($('chat-text-input').value.trim() || foto) perdite.push('Hai un messaggio non inviato: aggiornando andrà perso.');
        if (profilo && !ricorda) perdite.push('Dopo l’aggiornamento dovrai accedere di nuovo.');
        if (perdite.length && button.textContent !== 'Aggiorna comunque') {
            $('aggiornamento-testo').textContent = perdite.join(' '); button.textContent = 'Aggiorna comunque'; return;
        }
        richiesto = true; button.disabled = true; button.textContent = 'Aggiornamento…';
        if (!registrazione.waiting) { location.reload(); return; }
        registrazione.waiting.postMessage('ATTIVA');
        setTimeout(() => location.reload(), 8000); // Se il browser non segnala il cambio.
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden || Date.now() - controllo < 10 * 60 * 1000) return;
        controllo = Date.now(); registrazione.update().catch(() => {}); // Senza rete si riprova più avanti.
    });
}
if ('serviceWorker' in navigator) seguiAggiornamenti().catch(() => {
    $('sync-status').textContent = 'Installazione offline non disponibile. L’app resta utilizzabile online.';
});
$('btn-login').disabled = true;
const accessoSalvato = leggiLocale(SESSION_KEY,null);
if (accessoSalvato) await login(accessoSalvato);
document.documentElement.removeAttribute('data-avvio'); // Home se riuscito, altrimenti modulo con il motivo.
$('btn-login').disabled = false;

