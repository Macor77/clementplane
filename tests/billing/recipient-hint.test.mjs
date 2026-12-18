import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recipientHint} from '../../services/billing/recipient-hint.mjs';

const buyer=Object.freeze({siren:'000000001',country:'FR',category:'business'});
test('Un client sans adresse peut être enregistré sans lui attribuer celle du vendeur ou son e-mail',()=>{
  assert.match(recipientHint({...buyer,siren:''}).label,/SIREN/);
  assert.match(recipientHint({...buyer,siren:'123'}).label,/SIREN/);
  assert.match(recipientHint({...buyer,email:'contact@example.invalid'}).label,/renseigner/);
  for(const routing_address of ['contact@example.invalid','000000001@exemple.fr','000000001 TEST','000000002',
    '000000001_REPLYTO','000000001_', '000000001FORM','000000001_a.b']){
    assert.equal(recipientHint({...buyer,routing_address}).attention,true);
  }
});
test('Une adresse saisie reste distincte d’une confirmation de l’annuaire et d’un accord SUPER PDP',()=>{
  for(const routing_address of ['000000001','000000001_FORMATION']){
    const hint=recipientHint({...buyer,routing_address});
    assert.match(hint.label,/annuaire réel non consulté/);
    assert.doesNotMatch(hint.label,/reliée|vérifiée|validée/i);
    assert.match(hint.detail,/plusieurs services/);
  }
  assert.match(recipientHint({...buyer,routing_address:'315143296_21'}).detail,/bac à sable/);
});
test('Le conseil B2B français reste masqué pour les autres circuits',()=>{
  for(const change of [{country:'BE'},{category:'public'},{category:'individual'}]){
    assert.equal(recipientHint({...buyer,...change}),null);
  }
  assert.equal(recipientHint(null),null);
});
