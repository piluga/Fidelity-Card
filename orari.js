// Orari di CheMaria di riserva, mostrati finché il gestionale non ne pubblica di propri (sezione Orari del gestionale).
// Ogni giorno: elenco di fasce [apertura, chiusura]; [] = chiuso. Sette righe, dal lunedì alla domenica.
// null = nessun orario di riserva: l'app mostra solo gli orari del gestionale, se ci sono.
const giorno = [['09:30', '13:00'], ['16:30', '20:00']];
export const orari = [giorno, giorno, giorno, giorno, giorno, giorno, []];
