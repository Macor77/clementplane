import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryStatus} from '../../services/billing/delivery-status.mjs';
import {transmissionLabel} from '../../services/billing/providers/brevo-fixture.mjs';

test('distingue la simulation locale, la réponse perdue et le refus immédiat',()=>{
  assert.equal(deliveryStatus({state:'simulated'}),null);
  assert.match(deliveryStatus({sandbox:'reconciliation_required'}).detail,/deuxième fois/);
  assert.equal(deliveryStatus({sandbox:'rejected'}).title,'Dépôt refusé');
  assert.equal(deliveryStatus({sandbox:'unexpected'}).tone,'attention');
});

test('la réception du dépôt ne prouve ni validation, ni paiement',()=>{
  const attempt={sandbox:'submitted',events:[{provider:'brevo-fixture',code:'delivered'}]};
  assert.equal(deliveryStatus(attempt).tone,'pending');
  attempt.events.push({provider:'superpdp-sandbox',code:'api:validated'});
  assert.equal(deliveryStatus(attempt).tone,'recorded');
  attempt.events.push({provider:'superpdp-sandbox',code:'api:rejected'});
  assert.equal(deliveryStatus(attempt).title,'Pièce rejetée après le dépôt');
  assert.equal(transmissionLabel('superpdp-sandbox','constructor'),'constructor');
  assert.equal(transmissionLabel('superpdp-sandbox','fr:212'),'Encaissement signalé à la plateforme');
});

const timeline=(...codes)=>({sandbox:'submitted',events:codes.map(code=>({provider:'superpdp-sandbox',code}))});

test('un historique incomplet reste visible sans masquer un refus ou un rejet déjà lu',()=>{
  const partial=(...codes)=>deliveryStatus({...timeline(...codes),history_complete:false});
  for(const codes of [[],['api:validated'],['fr:200','fr:201','fr:202','fr:203']]){
    assert.equal(partial(...codes).title,'Suivi incomplet');
    assert.match(partial(...codes).detail,/redépose/);
  }
  assert.equal(partial('fr:203','fr:213').title,'Pièce rejetée après le dépôt');
  assert.equal(partial('fr:210').title,'Refus du destinataire');
  assert.equal(deliveryStatus({...timeline('fr:203'),history_complete:true}).title,'Mise à disposition');
});

test('la mise à disposition française ne prouve ni lecture ni règlement',()=>{
  const flow=['api:uploaded','fr:200','fr:201','fr:202','fr:203'];
  const status=deliveryStatus(timeline(...flow));
  assert.equal(status.title,'Mise à disposition');
  assert.match(status.detail,/lecture/);
  assert.match(status.detail,/paiement/);
  for (let n=200;n<=213;n++) {
    assert.notEqual(transmissionLabel('superpdp-sandbox','fr:'+n),'fr:'+n);
  }
  assert.equal(transmissionLabel('brevo-fixture','fr:203'),'fr:203');
  assert.equal(deliveryStatus(timeline('fr:212')).title,'Encaissement à vérifier');
});

test('les anomalies françaises restent visibles même si un autre événement arrive ensuite',()=>{
  for(const code of ['fr:206','fr:207','fr:208','fr:210','fr:213','fr:501','ppf:flow-1-rejected']){
    const status=deliveryStatus(timeline(code,'fr:200','fr:203','fr:212'));
    assert.equal(status.tone,'attention',code);
  }
  assert.match(deliveryStatus(timeline('fr:210')).title,/refus/i);
  assert.match(deliveryStatus(timeline('fr:213')).title,/rejet/i);
  assert.notEqual(deliveryStatus(timeline('ppf:rejected-ack')).tone,'attention');
  assert.equal(deliveryStatus(timeline('fr:203','fr:205')).title,'Dépôt suivi');
});

test('le dépôt d’un fichier fiscal ne suffit ni à établir un rejet ni à solder la facture',()=>{
  for(const code of ['ppf:rejected','ppf:refused','ppf:payment-received','ppf:payment-received-ack']){
    const events=timeline('fr:200','fr:203',code,'fr:202');
    const status=deliveryStatus(events);
    assert.equal(status.tone,'attention',code);
    assert.equal(status.title,'Historique à vérifier');
    assert.notEqual(transmissionLabel('superpdp-sandbox',code),code);
  }
  assert.equal(deliveryStatus(timeline('ppf:rejected','fr:213')).title,'Pièce rejetée après le dépôt');
  assert.equal(deliveryStatus(timeline('ppf:refused','fr:210')).title,'Refus du destinataire');
  assert.equal(deliveryStatus(timeline('ppf:payment-received','fr:212')).title,'Encaissement à vérifier');
  assert.equal(deliveryStatus(timeline('ppf:payment-received-rejected','fr:212')).title,'Rejet d’un flux fiscal');
  assert.equal(deliveryStatus(timeline('fr:203','ppf:flow-1-ack')).title,'Mise à disposition');
});

test('la concordance n’est affichée que sur un historique complet et sans alerte prioritaire',()=>{
  const check=(payment_check,...extra)=>deliveryStatus({...timeline('fr:203','fr:212',...extra),history_complete:true,payment_check});
  assert.equal(check('matched').title,'Encaissements concordants');
  assert.equal(check('mismatch').title,'Écart d’encaissement');
  for(const value of ['missing','ambiguous','correction','unavailable','other',null]){
    assert.equal(check(value).tone,'attention');
    assert.equal(check(value).title,'Encaissement à vérifier');
  }
  assert.equal(check('matched','fr:213').title,'Pièce rejetée après le dépôt');
  assert.equal(check('matched','fr:210').title,'Refus du destinataire');
  assert.equal(check('matched','ppf:payment-received-rejected').title,'Rejet d’un flux fiscal');
  assert.equal(deliveryStatus({...timeline('fr:212'),payment_check:'matched',history_complete:false}).title,'Suivi incomplet');
  assert.notEqual(deliveryStatus({...timeline('fr:212'),payment_check:'matched'}).tone,'recorded');
  assert.equal(deliveryStatus({...timeline('fr:203'),payment_check:'matched'}).title,'Mise à disposition');
});
