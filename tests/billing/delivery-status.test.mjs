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
