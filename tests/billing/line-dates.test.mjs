import test from 'node:test';
import assert from 'node:assert/strict';
import {copyDates,datesForNewLine,dateOptions} from '../../services/billing/line-dates.mjs';
import {billingDay} from '../../services/billing/billing-day.mjs';
import {addressLabel} from '../../services/billing/directory-view.mjs';
const date1='2026-12-18',date2='2026-12-19';
const source={nature:'service',label:'SST',service_dates:[date1,date2],unit_price:'560',line_note:'Session initiale'};
test('Les frais reprennent les jours distincts, sans prix, note, libellé, ni modification de la mission',()=>{
  const copied=datesForNewLine([source]);
  assert.deepEqual(copied.service_dates,[date1,date2]);
  assert.deepEqual(Object.keys(copied).sort(),['period_start','service_dates']);
  copied.service_dates[0]=date2;
  assert.equal(source.service_dates[0],date1);
  assert.deepEqual(datesForNewLine([source,{...source,service_dates:[date2,date1]}]),copyDates(source));
});
test('Une période reste une période, aucune supposition sur des dates différentes ou incomplètes',()=>{
  const period={...source,period_start:date1,service_dates:[date2]};
  assert.deepEqual(datesForNewLine([period]),{period_start:date1,service_dates:[date2]});
  for(const rows of [[],[period,source],[source,{...source,service_dates:['']}],[{...source,nature:'goods'}],[{...source,period_start:date2}]]){
    assert.equal(datesForNewLine(rows),null);
  }
  assert.deepEqual(dateOptions([source,{service_dates:['']},period]).map(x=>x.index),[0,2]);
});

test('Date de Paris, minuit, heure d’été, heure d’hiver et changement d’année',()=>{
  assert.equal(billingDay(0,new Date('2026-12-21T23:05:00Z')),'2026-12-22');
  assert.equal(billingDay(15,new Date('2026-12-22T19:00:00Z')),'2027-01-06');
  assert.equal(billingDay(1,new Date('2026-03-28T22:30:00Z')),'2026-03-29');
  assert.equal(billingDay(1,new Date('2026-10-24T22:30:00Z')),'2026-10-26');
  assert.equal(billingDay(1,new Date('2028-02-28T12:00:00Z')),'2028-02-29');
});
test('Une date invalide ne doit pas être propagée à une autre ligne',()=>{
  assert.equal(copyDates({service_dates:['2026-02-29']}),null);
  assert.equal(copyDates({period_start:'2026-02-31',service_dates:['2026-03-02']}),null);
});
test('Seules les deux adresses de l’exemple ont un nom de service connu',()=>{
  assert.equal(addressLabel('000000010_COMPTA'),'Comptabilité · 000000010_COMPTA');
  assert.equal(addressLabel('000000010_FORMATION'),'Formation · 000000010_FORMATION');
  assert.equal(addressLabel('000000099_COMPTA'),'000000099_COMPTA');
  assert.equal(addressLabel(null),'');
});
