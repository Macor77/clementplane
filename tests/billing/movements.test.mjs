import assert from 'node:assert/strict';
import test from 'node:test';
import {previewMovements} from '../../services/billing/providers/superpdp-movements.mjs';

const a={id:'a',entity:'A',invoice:'D',cents:7500,kind:'payment',state:'confirmed'};
const b={...a,id:'b',cents:4500};
const c={...a,id:'c',source:a.id,kind:'correction',state:'local'};
const check=(...events)=>previewMovements({entity:'A',invoice:'D',events});

test('fr:212 · un montant par mouvement puis correction ciblée sans cumul',()=>{
  const result=check(a,b,c);
  assert.deepEqual(result.rows.map(row=>row.amountCents),[7500,4500,-7500]);
  assert.equal(result.netCents,4500);
  assert.equal(result.simulation,true);
});
test('Deux versements identiques sont distincts et une commande rejouée est refusée',()=>{
  assert.equal(check(a,{...a,id:'b'},c).netCents,7500);
  assert.throws(()=>check(a,a),/double/);
  assert.throws(()=>check(a,c,{...c,id:'c2'}),/concordant/);
});
test('Coupure et annulation avant déclaration ne génèrent pas de correction automatique',()=>{
  assert.equal(check({...a,state:'unknown'},c).needsReview,true);
  assert.deepEqual(check({...a,state:'local'},b,c).rows.map(r=>r.amountCents),[4500]);
  assert.throws(()=>check({...a,state:'unknown'},{...c,state:'confirmed'}));
});
test('Isolation et centimes entiers, correction bornée à son original',()=>{
  for(const change of [{invoice:'E'},{entity:'B'},{source:'x'},{cents:7400}])assert.throws(()=>check(a,{...c,...change}));
  for(const cents of [NaN,0,-1,125.5,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>check({...a,cents}));
});

test('une annulation locale après transmission est signalée pour contrôle jusqu’au rapprochement',()=>{
  assert.equal(check(a,b,c).needsReview,true);
  assert.equal(check(a,b,c).rows.at(-1).review,true);
  assert.equal(check(a,b,{...c,state:'unknown'}).needsReview,true);
  assert.equal(check(a,b,{...c,state:'confirmed'}).needsReview,false);
  assert.equal(check({...a,state:'local'},b,c).needsReview,false);
});
