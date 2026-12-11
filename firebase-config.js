// Configurazione pubblica Firebase, mai password o chiavi di account di servizio.
// Mettere true solo dopo avere attivato Firebase Storage e pubblicato firebase/storage.rules.
export const fotoAttive = false;
export const firebaseConfig = Object.freeze({
    apiKey: 'AIzaSyBXWeuMtAw9Yv-OhTS0gErWNUNmc3fFa-Y',
    authDomain: 'fidelity-gestionale.firebaseapp.com',
    databaseURL: 'https://fidelity-gestionale-default-rtdb.europe-west1.firebasedatabase.app',
    projectId: 'fidelity-gestionale',
    storageBucket: 'fidelity-gestionale.firebasestorage.app',
    messagingSenderId: '578783219539',
    appId: '1:578783219539:web:05d673f465fc230e011ba6'
});
