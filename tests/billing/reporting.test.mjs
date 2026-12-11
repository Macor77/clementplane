import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareReportingDay} from '../../services/billing/reporting.mjs';

const day='2027-10-10',entity='fiction';
const row={entity_id:entity,number:'T1',issue_date:'2027-09-10',actual_date:day,kind:'transaction',source_id:'D1',scope:'b2c',
  breakdown:{t:{regime:'standard',rate:20,net:'10.01',tax:'2.00'},r:{regime:'standard',rate:10,net:'2.30',tax:'.23'.padStart(4,'0')}}};
const movement={...row,kind:'payment',source_id:'P1',amount:'7.25',allocation:{t:'6.05',r:'1.20'}};
test('agrège au centime par taux, sépare la date de règlement de la date de facture',()=>{
  const report=prepareReportingDay([row,{...row,source_id:'D2'},movement],entity,day);
  assert.equal(report.transaction.tax_exclusive_amount,'24.62');assert.equal(report.transaction.tax_total,'4.46');
  assert.equal(report.payment.date,day);assert.equal(report.payment.subtotals[0].amount,'6.05');assert.equal(report.ready,true);
  const intl=prepareReportingDay([{...movement,scope:'b2bint'}],entity,day).international[0];
  assert.equal(intl.issue_date,row.issue_date);assert.equal(intl.payment_date,day);assert.equal(intl.invoice_number,'T1');
});
test('les annulations, taux non attribués, opérations non qualifiées restent à vérifier',()=>{
  const report=prepareReportingDay([{...movement,correction:true},{...row,scope:'review'},{...movement,source_id:'P2',allocation:null}],entity,day);
  assert.equal(report.ready,false);assert.equal(report.review.length,3);assert.equal(report.payment,null);
});
test('rejette un mauvais émetteur, une journée incohérente, un doublon ou une ventilation fausse',()=>{
  for(const rows of [[row,row],[{...row,entity_id:'other'}],[{...row,actual_date:'2027-01-01'}],[{...movement,amount:'4.00'}]])
    assert.throws(()=>prepareReportingDay(rows,entity,day),/SCOPE|DUPLICATE|ALLOCATION/);
});
test('sépare produits et services dans le relevé B2C d’une journée',()=>{
  const mixed={...row,category:'mixed',lines:[{nature:'goods',net:'10.01',tax:'2.00',vat_rate:20},{nature:'service',net:'2.30',tax:'0.23',vat_rate:10}]};
  const report=prepareReportingDay([mixed,{...row,category:'goods',source_id:'D3'}],entity,day);
  assert.deepEqual(report.transactions.map(t=>[t.category_code,t.tax_exclusive_amount,t.tax_total]),[['TPS1','2.30','0.23'],['TLB1','22.32','4.23']]);
});
