import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareReportingDay,refreshReporting} from '../../services/billing/reporting.mjs';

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

test('Préparation automatique par journée, encaissement antidaté et annulation sur la journée d’origine',async()=>{
  const issue=row.issue_date;
  const data={documents:[{entity_id:entity,status:'issued',id:'D1',issued_on:issue},
    {entity_id:entity,status:'draft'},{entity_id:'other',status:'issued',issued_on:'2025-12-24'}],history:[]};
  const calls=[];
  const read=async(id,dates)=>{
    assert.equal(id,entity);calls.push(dates);
    const entries=[{...row,actual_date:issue,document_id:'D1'}];
    if(data.history.some(h=>h.kind==='payment'))entries.push({...movement,document_id:'D1'});
    if(data.history.some(h=>h.kind==='reverse'))entries.push({...movement,source_id:'R1',correction:true,document_id:'D1'});
    return entries.filter(e=>dates.includes(e.actual_date));
  };
  let state=await refreshReporting(entity,data,read);
  assert.equal(state.days.get(issue).report.transaction.tax_exclusive_amount,'12.31');
  data.history.push({kind:'payment',entity_id:entity,id:'P1',data:{date:day}});
  state=await refreshReporting(entity,data,read,state);
  assert.equal(state.days.get(day).report.payment.date,day);
  data.history.push({kind:'reminder',entity_id:entity,id:'A1'});
  state=await refreshReporting(entity,data,read,state);
  assert.deepEqual(calls,[[issue],[day]]);
  data.history.unshift({kind:'reverse',entity_id:entity,id:'R1',data:{payment_id:'P1'}});
  state=await refreshReporting(entity,data,read,state);
  assert.deepEqual(calls,[[issue],[day],[day]]);
  assert.equal(state.days.get(day).report.ready,false);
  assert.equal(state.days.get(day).report.payment,null);
  assert.equal(state.checks.get('D1'),'correction');
  assert.equal(state.days.get(issue).report.ready,true);
});

test('Le contrôle en arrière-plan isole les entreprises et rejette une mauvaise journée',async()=>{
  const data={documents:[{entity_id:entity,status:'issued',issued_on:day}],history:[]};
  for(const entry of [{...row,entity_id:'other'},{...row,actual_date:'2026-09-10'}])
    await assert.rejects(refreshReporting(entity,data,async()=>[entry]),/BILLING_REPORT_SCOPE/);
  const previous=await refreshReporting(entity,data,async()=>[row]);
  const next=await refreshReporting('other',{...data,documents:[{entity_id:'other',status:'issued',issued_on:day}]},async()=>[],previous);
  assert.equal(next.days.get(day).report.transaction,null);
  assert.equal(await refreshReporting(entity,data,()=>assert.fail('lecture après démontage'),null,()=>false),null);
});

test('annulation liée à un paiement précis, sans perdre les autres encaissements',()=>{
  const paid={...movement,document_id:'D1'};
  const reversal={...paid,source_id:'R1',correction:true,reversal_of:'P1'};
  const result=prepareReportingDay([reversal,paid,{...paid,source_id:'P2'}],entity,day);
  assert.deepEqual(result.review,['R1']);
  assert.deepEqual(result.payment.subtotals.map(s=>s.amount),['6.05','1.20']);
  for(const rows of [[reversal],[paid,{...reversal,document_id:'D2'}],
    [paid,{...reversal,amount:'1.00'}],[paid,reversal,{...reversal,source_id:'R2'}]]){
    assert.throws(()=>prepareReportingDay(rows,entity,day),/BILLING_REPORT_REVERSAL/);
  }
});
