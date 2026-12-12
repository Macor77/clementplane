export const money = n => new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'}).format(n);
export const kinds = {invoice:'Facture',deposit:'Facture d’acompte',credit:'Avoir',correction:'Facture rectificative'};
export const regimes = {standard:'TVA applicable',franchise:'Franchise en base',training_exempt:'Formation exonérée'};

export function displayDate(iso){
  if(!iso)return '—';
  const date=String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return date?date[3]+'/'+date[2]+'/'+date[1]:String(iso);
}

export function servicePeriod(snapshot) {
  if(snapshot.service_start&&snapshot.service_start!==snapshot.service_date)
    return 'Du '+displayDate(snapshot.service_start)+' au '+displayDate(snapshot.service_date);
  return 'Le '+displayDate(snapshot.service_date);
}
export function frameworkLabel(snapshot) {
  return ({subcontract:'Sous-traitance',joint:'Cotraitance',other:snapshot.framework_label})[snapshot.service_framework]||'';
}

export function operationLabel(snapshot) {
  return ({goods:'Livraison de biens',mixed:'Vente de biens et prestation de services'})[snapshot.amounts?.category]||'Prestation';
}

export const regimeOptions = {...regimes,training_exempt:'Exonéré'};

export function interventionDetails(line) {
  if(!line.service_dates)return [];
  const dates=[...new Set(line.service_dates)].sort();
  const when=line.period_start?servicePeriod({service_start:line.period_start,service_date:dates[0]}):
    (dates.length===1?'Le ':'Les ')+dates.map(displayDate).join(', ');
  const place=[line.city,line.postal_prefix&&'('+line.postal_prefix+')'].filter(Boolean).join(' ');
  return [when,line.final_client&&'Client final · '+line.final_client,place].filter(Boolean);
}
