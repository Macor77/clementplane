import test from 'node:test';
import assert from 'node:assert/strict';
import {sameMissionCustomer,suggestedCustomer} from '../../services/billing/mission-customer.mjs';

const mission={organization_id:'of-a',customer_name:'Cap Formation'};
const clients=[{id:'a',legal_name:'Cap SARL'},{id:'b',legal_name:'Cap Formation'}];
const directory=[{organization_id:'of-a',organization_name:'Cap Formation',customer_id:'a'}];

test('Le lien avec l’OF prime sur le nom commercial et reste propre à l’émetteur',()=>{
  assert.equal(suggestedCustomer([mission],clients,directory),clients[0]);
  assert.equal(suggestedCustomer([mission],[clients[1]],directory),null);
  assert.equal(suggestedCustomer([mission],clients,[...directory,{...directory[0],customer_id:'b'}]),null);
  assert.equal(suggestedCustomer([mission],clients,[{...directory[0],organization_id:'of-b'}]),null);
  assert.equal(sameMissionCustomer([mission,{...mission,organization_id:'of-b'}]),false);
});
test('Une mission personnelle reprend une fiche unique et laisse les homonymes au choix du formateur',()=>{
  const personal={customer_name:'  CAP  Formation  '};
  assert.equal(suggestedCustomer([personal],clients,[]),clients[1]);
  assert.equal(suggestedCustomer([personal],clients,directory),null);
  assert.equal(suggestedCustomer([{}],clients,directory),null);
});
