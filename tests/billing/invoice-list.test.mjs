import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentProjection,initialList,invoiceOverview,selectInvoices,issuePeriod} from '../../services/billing/invoice-list.mjs';

const day='2026-12-12';
const document=(id,extra={})=>({entity_id:'A',id,number:'F-'+id,status:'issued',kind:'invoice',customer_name:'École de Paris',issued_at:'2026-12-10T12:00:00Z',...extra});
const balance=(id,extra={})=>({entity_id:'A',id,gross:'300.10',paid:'100.10',remaining:'200',applied:0,due_date:day,...extra});
const data={
  documents:[document(1,{reference:'BC-456'}),document(2,{customer_name:'Atelier'}),document(3,{kind:'credit'}),
    document(4,{status:'draft',number:null,issued_at:null,customer_name:null}),document(5,{kind:'deposit'}),document(6,{kind:'correction'})],
  balances:[balance(1),balance(2,{paid:50,remaining:150,applied:'100.10',suspended:true,due_date:'2026-12-11'}),
    balance(5,{paid:'300.10',remaining:'0',suspended:true}),balance(6,{paid:0,remaining:'300.10',due_date:'2027-01-15'})],
};
const {rows,totals,counts}=invoiceOverview(data,day);
const ids=opt=>selectInvoices(rows,{...initialList,...opt}).map(r=>r.d.id);

test('Balances officielles en centimes, avoir déduit une seule fois, brouillon exclu',()=>{
  assert.deepEqual(totals,{billed:1100.30,paid:450.20,open:650.10,late:150,disputed:150});
  assert.deepEqual(counts,{all:6,open:3,paid:1,draft:1,case:2,late:1});
  assert.equal(rows[2].b,null);
  assert.equal(rows[2].state.label,'Avoir');
  assert.equal(rows[3].state.label,'Brouillon');
});
test('Jour de l’échéance inclus, litige distinct du paiement, filtres cumulables',()=>{
  assert.equal(rows[0].state.label,'Paiement partiel');
  assert.deepEqual(ids({view:'late'}),[2]);
  assert.deepEqual(ids({view:'case',search:'ecole'}),[5]);
  assert.deepEqual(ids({view:'open',search:'paris F-1'}),[1]);
  assert.deepEqual(ids({search:' bc-456 '}),[1]);
  assert.deepEqual(ids({view:'draft'}),[4]);
  assert.deepEqual(ids({view:'paid'}),[5]);
  assert.deepEqual(ids({view:'open',sort:'balance'}),[6,1,2]);
  assert.deepEqual(ids({view:'open',sort:'due'}),[2,1,6]);
  assert.equal(ids({sort:'client'})[1],2);
});
test('Une annulation de paiement remet la facture à encaisser, sans double comptage',()=>{
  const result=invoiceOverview({documents:[document(1)],balances:[balance(1,{paid:0,remaining:'300.10'})]},day);
  assert.equal(result.rows[0].state.label,'À encaisser');
  assert.equal(result.totals.open,300.10);
  assert.equal(result.totals.paid,0);
});
test('Sans solde correspondant ou en cas de trop-perçu, aucune dette fictive',()=>{
  const result=invoiceOverview({documents:[document(1),document(2),document(3)],
    balances:[balance(1,{entity_id:'B'}),balance(2,{paid:400,remaining:-99.90})]},day);
  assert.deepEqual(result.rows.map(r=>r.state.label),['À vérifier','Trop-perçu','À vérifier']);
  assert.equal(result.totals.open,0);assert.equal(result.counts.paid,0);
});

test('Dates des encaissements réels, hors annulations et autres émetteurs',()=>{
  const entry=(id,date)=>({entity_id:'A',document_id:1,id,kind:'payment',data:{date}});
  const history=[entry(1,'2026-12-10'),entry(2,'2026-12-11'),entry(3,'2026-12-08'),
    {...entry(4,'2026-12-12'),entity_id:'B'},{kind:'reverse',entity_id:'A',document_id:1,data:{payment_id:2}}];
  const result=invoiceOverview({...data,history},day);
  assert.deepEqual(result.rows[0].payment,{count:2,latest:'2026-12-10'});
  assert.equal(result.totals.paid,totals.paid);
});

test('Périodes d’émission inclusives, changement d’année et année bissextile',()=>{
  const range=(period,date='2026-01-10')=>issuePeriod({period},date);
  assert.equal(range('all'),null);
  assert.deepEqual(range('month','2024-02-29'),{from:'2024-02-01',to:'2024-02-29'});
  assert.deepEqual(range('lastMonth'),{from:'2025-12-01',to:'2025-12-31'});
  assert.deepEqual(range('quarter','2026-06-30'),{from:'2026-04-01',to:'2026-06-30'});
  assert.deepEqual(range('lastQuarter'),{from:'2025-10-01',to:'2025-12-31'});
  assert.deepEqual(range('year'),{from:'2026-01-01',to:'2026-12-31'});
  assert.deepEqual(range('lastYear'),{from:'2025-01-01',to:'2025-12-31'});
  assert.ok(issuePeriod({period:'custom',from:day,to:'2026-11-30'},day).error);
  assert.ok(issuePeriod({period:'custom',from:day,to:''},day).error);
});

test('Le tableau, les compteurs et les soldes suivent les pièces émises, même payées plus tard',()=>{
  const november={documents:[document(1,{issued_on:'2026-11-01'}),document(2,{issued_on:'2026-11-30'}),
    document(3,{issued_on:'2026-12-01'}),document(4,{status:'draft',issued_on:null})],
    balances:[balance(1),balance(2,{suspended:true,due_date:'2026-12-01'}),balance(3)],
    history:[{entity_id:'A',kind:'payment',id:1,document_id:1,data:{date:day}}]};
  const result=invoiceOverview(november,day,issuePeriod({period:'lastMonth'},day));
  assert.deepEqual(result.rows.map(r=>r.d.id),[1,2]);
  assert.equal(result.rows[0].payment.latest,day);
  assert.deepEqual(result.totals,{billed:600.20,paid:200.20,open:400,late:200,disputed:200});
  assert.deepEqual(result.counts,{all:2,open:2,late:1,case:1,paid:0,draft:0});
  assert.equal(invoiceOverview(november,day).counts.draft,1);
  const single=issuePeriod({period:'custom',from:'2026-11-30',to:'2026-11-30'},day);
  assert.deepEqual(invoiceOverview(november,day,single).rows.map(r=>r.d.id),[2]);
  assert.equal(invoiceOverview(november,day,issuePeriod({period:'lastYear'},day)).totals.billed,0);
});

test('prévisualisation des saisies et corrections en centimes sur une facture de services',()=>{
  const move=(remaining,amount,action='payment')=>paymentProjection({paid:300-remaining,remaining},action,amount);
  assert.deepEqual(move(225,'45'),{paid:120,remaining:180});
  assert.deepEqual(move(180,'75.00','reverse'),{paid:45,remaining:255});
  assert.deepEqual(move(180,'45.00','reverse'),{paid:75,remaining:225});
  assert.deepEqual(paymentProjection({paid:'0.10',remaining:'0.20'},'payment','0.20'),{paid:0.3,remaining:0});
  assert.deepEqual(paymentProjection({paid:'0.30',remaining:'0.00'},'reverse','0.10'),{paid:0.2,remaining:0.1});
  for(const amount of ['0','-1','1e1','0.001','225.01','',null,'9999999999999999999'])
    assert.equal(move(225,amount),null);
  assert.equal(move(180,121,'reverse'),null);
  assert.equal(move(180,1,'reminder'),null);
});
