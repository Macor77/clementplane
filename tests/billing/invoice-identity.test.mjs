import test from 'node:test';
import assert from 'node:assert/strict';
import {identityLines,issuerName,taxNotices} from '../../services/billing/invoice-identity.mjs';

test('formation, franchise, débits et identité dépendent des opérations et de la date de la pièce',()=>{
  const s={seller:{name:'Atelier fictif',siren:'000000001',print_identity:{status:'ei',civil_name:'Alice Exemple',nda:'00000000001',region:'Île-de-France'}},
    issued_on:'2026-12-11',amounts:{lines:[{regime:'training_exempt',nature:'service'},{regime:'standard',nature:'goods'}]},fiscal:{tax_basis:'debits'}};
  assert.equal(issuerName(s),'Alice Exemple EI');
  assert.match(identityLines(s).join(' '),/00000000001/);
  assert.match(taxNotices(s).join(' '),/261, 4, 4°, a du CGI/);
  assert.match(taxNotices(s).join(' '),/débits/);
  s.amounts.lines=[{regime:'franchise',nature:'goods'}];
  assert.doesNotMatch(identityLines(s).join(' '),/déclaration/i);
  assert.deepEqual(taxNotices(s),['TVA non applicable, article 293 B du CGI.']);
  s.issued_on='2027-01-01';
  assert.match(taxNotices(s)[0],/L. 233-3 du CIBS/);
});

test('aperçu à minuit à Paris et réouverture d’une facture déjà émise',()=>{
  const s={amounts:{lines:[{regime:'franchise'},{regime:'training_exempt'}]}};
  const before=new Date('2026-12-31T22:59:59Z');
  const midnight=new Date('2026-12-31T23:00:00Z');
  const previous=taxNotices(s,before);
  assert.equal(previous.length,2);
  for(const entry of previous)assert.match(entry,/CGI/);
  const next=taxNotices(s,midnight);
  assert.equal(next.length,2);
  for(const entry of next)assert.match(entry,/CIBS/);
  assert.deepEqual(taxNotices({...s,issued_on:'2026-12-31'},midnight),previous);
});
