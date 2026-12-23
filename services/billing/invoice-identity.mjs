import {money} from './display.mjs';
import {billingDay} from './billing-day.mjs';

export function issuerName(s) {
  const profile=s.seller.print_identity || {};
  if (profile.status==='ei') return (profile.civil_name || s.seller.name) + ' EI';
  return s.seller.name;
}

export function identityLines(s) {
  const p=s.seller.print_identity || {};
  const service=s.amounts.lines.some(l=>l.nature!=='goods');
  return [
    p.status==='ei' && p.civil_name && p.civil_name!==s.seller.name && s.seller.name,
    p.status==='company' && [p.form,p.capital && 'au capital de '+money(p.capital)].filter(Boolean).join(' '),
    p.office && 'Siège · '+p.office,
    p.siret && 'SIRET '+p.siret,
    p.registry && 'RCS '+p.registry+' · '+s.seller.siren,
    p.ape && 'Code APE '+p.ape,
    service && p.nda && p.region && 'Déclaration d’activité enregistrée sous le numéro '+p.nda+' auprès du préfet de région de '+p.region+'.',
  ].filter(Boolean);
}

export function taxNotices(s, now = new Date()) {
  const used=new Set(s.amounts.lines.map(l=>l.regime));
  const newCode=(s.issued_on || billingDay(0,now))>='2027-01-01';
  return [
    used.has('franchise') && ('TVA non applicable, '+(newCode?'article L. 233-3 du CIBS.':'article 293 B du CGI.')),
    used.has('training_exempt') && ('Formation professionnelle continue exonérée de TVA, '+(newCode?'article L. 213-93 du CIBS.':'article 261, 4, 4°, a du CGI.')),
    used.has('standard') && s.fiscal?.tax_basis==='debits' && 'Option pour le paiement de la taxe d’après les débits.',
  ].filter(Boolean);
}
