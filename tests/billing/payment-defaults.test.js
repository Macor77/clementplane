import {expect, test} from 'vitest';
import {initialPaymentFields, missingPaymentFields} from '../../src/billing/paymentDefaults';

test('première configuration avec les valeurs vides renvoyées par le registre',()=>{
  const row=Object.freeze({revision:0,terms_days:30,default_terms:'',print_identity:{ape:'85.59A'}});
  const fields=initialPaymentFields(row,true);
  expect(fields.days).toBe(30);
  expect(fields.terms).toMatch(/virement.*échéance/);
  expect(fields.terms).not.toMatch(/\d/);
  expect(fields.recovery_notice).toMatch(/40 €.*recouvrement/);
  expect(fields.penalty_notice).toMatch(/lendemain.*trois fois le taux d’intérêt légal/);
  expect(fields.discount_notice).toMatch(/Aucun escompte/);
  expect(fields).not.toHaveProperty('notices');
  expect(initialPaymentFields({revision:0},true)).toEqual(fields);
});

test('les conditions saisies priment, y compris un délai nul',()=>{
  const row={revision:0,terms_days:0,default_terms:'À réception',recovery_notice:'Mon indemnité'};
  expect(initialPaymentFields(row,true)).toMatchObject({
    days:0,terms:'À réception',recovery_notice:'Mon indemnité',penalty_notice:expect.any(String),
  });
});

test('aucune proposition automatique sur des paramètres déjà enregistrés',()=>{
  const row={revision:3,terms_days:15,default_terms:'Par chèque',discount_notice:'Remise de 1 %'};
  const fields=initialPaymentFields(row,true);
  expect(fields).toEqual({days:15,terms:'Par chèque',discount_notice:'Remise de 1 %',recovery_notice:'',penalty_notice:''});
  expect(Object.keys(missingPaymentFields(fields)).sort()).toEqual(['penalty_notice','recovery_notice']);
});

test('la complétion manuelle cible uniquement les champs vides, sans remplacer le comptant',()=>{
  const fields=Object.freeze({...initialPaymentFields({revision:0},true),days:'0',penalty_notice:'  ',terms:'Mon texte'});
  expect(missingPaymentFields(fields)).toEqual({penalty_notice:expect.stringContaining('taux')});
  expect(missingPaymentFields({...fields,days:''})).toMatchObject({days:30});
  expect(missingPaymentFields({...fields,penalty_notice:'Autre taux'})).toEqual({});
});

test('les fiches clients restent libres de suivre les paramètres ou de les remplacer',()=>{
  const empty={days:'',terms:'',discount_notice:'',penalty_notice:'',recovery_notice:''};
  expect(initialPaymentFields(undefined,false)).toEqual(empty);
  expect(initialPaymentFields({revision:0,terms_days:null,default_terms:'Ignoré'},false)).toEqual(empty);
  expect(initialPaymentFields({revision:1,terms_days:0,payment_terms:'Au comptant'},false))
    .toEqual({...empty,days:0,terms:'Au comptant'});
});
