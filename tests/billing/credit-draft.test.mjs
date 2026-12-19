import test from 'node:test';
import assert from 'node:assert/strict';
import {creditDraft} from '../../services/billing/credit-draft.mjs';

function example(kind='invoice'){
  const buyer={name:'Client',address:'Rue du client',country:'FR',category:'business',siren:'000000001',
    email:'secret@example.invalid',routing_address:'SECRET-DIRECTORY'};
  const seller={name:'Formateur',siren:'000000002',print_identity:{logo:'SECRET-LOGO'}};
  const item={id:'source',entity_id:'company',customer_id:'customer',status:'issued',number:'FA-42',kind,gross:312};
  const lines=[
    {label:'Formation',unit:'jour',nature:'service',quantity:'2',unit_price:'100.0000',discount_pct:'10',vat_rate:'20',regime:'standard',
      service_dates:['2026-12-10','2026-12-14'],final_client:'Exemple',city:'Paris',postal_prefix:'75',net:180,tax:36},
    {label:'Produit',unit:'pièce',nature:'goods',quantity:'1',unit_price:'96',vat_rate:'0',regime:'franchise',net:96,tax:0,
      period_start:'2026-12-05',service_dates:['2026-12-07'],mission_id:'SECRET-MISSION'}
  ];
  const record={...item,content:{requires_order:true,requires_nda:true,lines:[],billing_email:buyer.email},
    snapshot:{number:item.number,kind,simulation:true,buyer,seller,reference:'BC-42',notes:'SECRET-NOTES',
      service_framework:'ordinary',electronic_framework:'ordinary',issued_on:'2026-12-16',due_date:'2027-01-15',
      missions:[{id:'SECRET-MISSION'}],ship_to:{street:'Rue test',city:'Paris',postal:'75000',country:'FR'},
      amounts:{lines,gross:item.gross,currency:'EUR',deposits:[],transfer_iban:'SECRET-IBAN'}}};
  const data={settings:{id:item.entity_id,siren:seller.siren},customers:[{id:'customer',entity_id:item.entity_id,
    category:buyer.category,country:buyer.country,siren:buyer.siren,legal_name:'Client',address:'Rue du client'}],
    documents:[{...item}],balances:[{...item,paid:0,applied:0,remaining:item.gross}],history:[]};
  return {record,data};
}

test('Avoir modifiable pour une facture ou une rectification sans reprendre son numéro, ses missions ni ses données de transmission',()=>{
  for(const kind of ['invoice','correction']){
    const {record,data}=example(kind);
    const before=structuredClone(record);
    const credit=creditDraft('company',record,data);
    assert.equal(credit.original_id,record.id);
    assert.equal(credit.customer_id,record.customer_id);
    assert.equal(credit.number,undefined);
    assert.equal(credit.id,undefined);
    const {content}=credit;
    assert.equal(content.reference,'BC-42');
    assert.equal(content.requires_order,true);
    assert.equal(content.requires_nda,true);
    assert.deepEqual(content.lines[0],{label:'Formation',unit:'jour',nature:'service',quantity:'2',unit_price:'100.0000',
      discount_pct:'10',regime:'standard',vat_rate:'20',service_dates:['2026-12-10','2026-12-14'],final_client:'Exemple',city:'Paris',postal_prefix:'75'});
    assert.equal(content.lines[1].period_start,'2026-12-05');
    assert.equal(content.lines[1].regime,'franchise');
    assert.deepEqual(content.ship_to,record.snapshot.ship_to);
    assert.doesNotMatch(JSON.stringify(credit),/SECRET|secret@example|2027-01-15|FA-42|routing_address|transfer_iban|recipient_route|billing_email/);
    content.lines[0].service_dates.push('2026-12-15');
    content.lines[0].unit_price='75';
    content.ship_to.city='Lyon';
    assert.deepEqual(record,before);
  }
});

test('Le raccourci reste indisponible si le solde, le client, le type ou l’émetteur ne concordent pas',()=>{
  for(const invalid of [
    (r,d)=>d.balances.splice(0),
    (r,d)=>d.documents.splice(0),
    (r,d)=>d.customers.splice(0),
    (r,d)=>d.balances[0].paid=1,
    (r,d)=>d.balances[0].applied=10,
    (r,d)=>d.balances[0].remaining=302,
    (r,d)=>d.balances[0].paid=null,
    (r,d)=>d.balances[0].customer_id='other',
    (r,d)=>d.balances[0].entity_id='other',
    (r,d)=>d.customers[0].entity_id='other',
    (r,d)=>d.customers[0].siren='000000003',
    (r,d)=>d.settings.siren='000000003',
    (r,d)=>d.history.push({entity_id:r.entity_id,document_id:r.id,kind:'payment'}),
    r=>r.status='draft',
    r=>r.snapshot.number='FA-41',
    r=>r.snapshot.amounts.deposits=[{number:'A-1'}],
    r=>r.snapshot.amounts.gross=311,
    r=>r.snapshot.service_framework='subcontract',
    r=>r.snapshot.amounts.lines=[],
    r=>r.snapshot.amounts.lines[0].unit_price=null,
    r=>r.snapshot.amounts.lines[0].service_dates=[],
    r=>r.snapshot.amounts.lines[0].service_dates=['2026-02-31'],
    r=>r.snapshot.amounts.lines[1].period_start='2026-12-31',
    r=>r.snapshot.amounts.lines[0].regime='unknown',
    r=>r.snapshot.amounts.lines[0].label='',
  ]){
    const {record,data}=example();
    invalid(record,data);
    assert.equal(creditDraft('company',record,data),null,String(invalid));
  }
  for(const kind of ['credit','deposit']){
    const {record,data}=example(kind);
    assert.equal(creditDraft('company',record,data),null);
  }
  const {record,data}=example();
  assert.equal(creditDraft('elsewhere',record,data),null);
});
