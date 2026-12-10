export const money = n => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n);
export const kinds = {invoice:'Facture',deposit:'Facture d’acompte',credit:'Avoir',correction:'Facture rectificative'};
export const regimes = {standard:'TVA applicable',franchise:'Franchise en base',training_exempt:'Formation exonérée'};

export function displayDate(iso){
  if(!iso)return '—';
  const date=String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return date?date[3]+'/'+date[2]+'/'+date[1]:String(iso);
}
