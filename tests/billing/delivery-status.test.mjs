import test from 'node:test';
import assert from 'node:assert/strict';
import {correctionPreview,deliveryStatus} from '../../services/billing/delivery-status.mjs';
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

test('simulation de correction ciblée, versements distincts puis annulation du seul premier versement',()=>{
  const day='2026-12-17';
  const record={...timeline('fr:200','fr:201','fr:202','fr:203','fr:212','fr:212'),
    payment_check:'correction',history_complete:true,payment_summary:{reversed:1,reversed_amount:75},
    payment_projection:[{day,cents:7500,cancelled:true},{day,cents:4500,cancelled:false}]};
  const preview=correctionPreview(record,'company','invoice');
  assert.deepEqual(preview,{reported:120,adjustment:-75,net:45,rows:[
    {number:'1',day,amount:75},{number:'2',day,amount:45},{number:'1',day,amount:-75}]});
  assert.equal(deliveryStatus(record).title,'Encaissement à vérifier');
  assert.deepEqual(correctionPreview(record,'company','invoice'),preview);
});

test('aucune estimation si le rapprochement ou le montant annulé est incertain',()=>{
  const record={...timeline('api:validated','fr:212'),payment_check:'correction',history_complete:true,
    payment_summary:{reversed:1,reversed_amount:75},
    payment_projection:[{day:'2026-12-17',cents:7500,cancelled:true}]};
  assert.equal(correctionPreview(record,'company','invoice').net,0);
  for(const change of [{history_complete:false},{payment_check:'ambiguous'},{payment_check:'mismatch'},
    {payment_summary:{reversed:1,reversed_amount:45}},{payment_projection:null},
    timeline('fr:212'),timeline('api:validated','fr:212','fr:213'),
    timeline('api:validated','fr:212','fr:212'),timeline('api:validated','fr:212','ppf:refused'),
    ...[{cents:0},{cents:7500.1},{cancelled:false},{day:'2026-02-31'}].map(patch=>
      ({payment_projection:[{...record.payment_projection[0],...patch}]}))]){
    assert.equal(correctionPreview({...record,...change},'company','invoice'),null);
  }
});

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
  const check=(payment_check,...extra)=>deliveryStatus({...timeline('api:validated','fr:212',...extra),history_complete:true,payment_check});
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

test('un écart partiel distingue les règlements sans retour, les retours sans saisie et une annulation',()=>{
  const result=(payment_check,payment_summary,extra={})=>deliveryStatus({...timeline('api:validated','fr:212'),
    payment_check,payment_summary,history_complete:true,...extra});
  const pending={matched:1,pending:1,pending_amount:45};
  const item=result('mismatch',pending);
  assert.equal(item.title,'Rapprochement partiel');
  assert.match(item.detail,/45,00/);
  assert.match(result('mismatch',{matched:2,unlinked:1},timeline('api:validated','fr:212','fr:212','fr:212')).detail,/sans règlement local/);
  assert.match(result('matched',{matched:2},timeline('api:validated','fr:212','fr:212')).detail,/2 règlements/);
  const correction=result('correction',{reversed:1,reversed_amount:75});
  assert.match(correction.detail,/75,00/);
  assert.match(correction.detail,/plateforme/);
  for(const partial of [{history_complete:false},{history_complete:undefined},timeline('fr:212','fr:213')]){
    assert.doesNotMatch(result('mismatch',pending,partial).detail,/45,00/);
  }
  for(const pending_amount of [-10,null,'75','NaN',Infinity]){
    assert.equal(result('mismatch',{...pending,pending_amount}).title,'Écart d’encaissement');
  }
});

test('un décompte contradictoire ne confirme aucun règlement supplémentaire',()=>{
  const status=(payment_check,payment_summary,...codes)=>deliveryStatus({
    ...timeline('api:validated','fr:212',...codes),payment_check,payment_summary,history_complete:true});
  for(const [summary,...extra] of [
    [{matched:2}],[{matched:1},'fr:212'],[undefined,'fr:212'],[{matched:'1'}],
    [{matched:1,pending:1,pending_amount:45}],[{matched:1,reversed:1,reversed_amount:75}],
    [{matched:2},'ppf:payment-received','ppf:payment-received-ack'],
  ])assert.equal(status('matched',summary,...extra).title,'Encaissement à vérifier');
  for(const summary of [{matched:2,pending:1,pending_amount:45},{matched:1,unlinked:1},
    {matched:1,pending:1,pending_amount:45.004}])
    assert.equal(status('mismatch',summary).title,'Écart d’encaissement');
  assert.match(status('mismatch',{matched:1,pending:1,pending_amount:0.29}).detail,/0,29/);
});

test('les accusés fiscaux associés ne masquent ni ne multiplient les 75 + 45 − 75',()=>{
  const day='2026-12-17';
  const delivery={payment_check:'correction',history_complete:true,
    payment_summary:{reversed:1,reversed_amount:75},
    payment_projection:[{day,cents:7500,cancelled:true},{day,cents:4500,cancelled:false}]};
  const trace=['fr:200','fr:201','fr:202','fr:203','fr:212','fr:212'];
  const preview=(...extra)=>correctionPreview({...delivery,...timeline(...trace,...extra)},'A','D');
  const expected=preview();
  assert.equal(expected.net,45);
  const fiscal=['ppf:payment-received','ppf:payment-received-ack'];
  assert.deepEqual(preview(...fiscal,...fiscal),expected);
  assert.deepEqual(preview('ppf:validated','ppf:validated-ack','fr:204','fr:205','fr:211',...fiscal),expected);
  for(const code of ['ppf:payment-received-rejected','fr:213','fr:999','ppf:refused-ack','ppf:rejected'])
    assert.equal(preview(...fiscal,code),null);
  for(const code of fiscal)assert.equal(preview(...fiscal,...fiscal,code),null);
  for(const data of [{reversed_amount:75.004},{matched:2}])
    assert.equal(correctionPreview({...delivery,...timeline(...trace),
      payment_summary:{...delivery.payment_summary,...data}},'A','D'),null);
});

test('un encaissement isolé ne confirme rien, même accompagné d’un total ou d’un accusé fiscal',()=>{
  const base={history_complete:true,payment_check:'matched'};
  for(const trail of [[],['api:uploaded'],['fr:203'],['fr:200','fr:201','fr:203'],
    ['ppf:payment-received','ppf:payment-received-ack'],['api:validated','fr:999']]){
    for(const payment_summary of [null,{matched:1}]){
      const data={...timeline(...trail,'fr:212'),...base,payment_summary};
      assert.equal(deliveryStatus(data).title,'Encaissement à vérifier');
      data.events.push({provider:'brevo-fixture',code:'api:validated'});
      assert.equal(deliveryStatus(data).tone,'attention');
    }
  }
  for(const trail of [['fr:201','fr:203','fr:200','fr:202'],['api:validated']]){
    const data={...timeline('fr:212',...trail),...base,payment_summary:{matched:1}};
    assert.equal(deliveryStatus(data).title,'Encaissements concordants');
    assert.equal(deliveryStatus({...data,payment_projection:[{cancelled:true}]}).tone,'attention');
  }
});

test('la correction reste locale et la relecture ne multiplie pas le montant à contrôler',()=>{
  const day='2026-12-17';
  const delivery={...timeline('api:validated','fr:212','fr:212','fr:212','ppf:payment-received-ack'),
    history_complete:true,payment_check:'correction',payment_summary:{reversed:2,reversed_amount:0.29},
    payment_projection:[{day,cents:7,cancelled:true},{day,cents:17,cancelled:false},{day,cents:22,cancelled:true}]};
  const source=structuredClone(delivery);
  const preview=correctionPreview(delivery,'A','D');
  assert.equal(preview.reported,0.46);
  assert.equal(preview.adjustment,-0.29);
  assert.equal(preview.net,0.17);
  assert.equal(deliveryStatus(delivery).tone,'attention');
  assert.deepEqual(correctionPreview(delivery,'A','D'),preview);
  assert.deepEqual(delivery,source);
  // A new signal, including a possible correction, must be reconciled first.
  delivery.events.push({provider:'superpdp-sandbox',code:'fr:212'});
  assert.equal(correctionPreview(delivery,'A','D'),null);
  assert.equal(deliveryStatus(delivery).tone,'attention');
});
