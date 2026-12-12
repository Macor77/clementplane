import test from 'node:test';
import assert from 'node:assert/strict';
import {initialList,invoiceOverview,selectInvoices} from '../../services/billing/invoice-list.mjs';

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
