import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {renderPrintInvoice} from '../../services/billing/invoice-layout.mjs';
import {createFinalizer} from '../../supabase/functions/billing-finalize/handler.mjs';

const origin='https://pilot.example.invalid';
const url='https://db.example.invalid';
const config={origin,url,anonKey:'example-public',serviceKey:'example-server'};
const ticket='00000000-0000-4000-8000-000000000001';
const account='00000000-0000-4000-8000-000000000002';
const id='00000000-0000-4000-8000-000000000003';
const entity='00000000-0000-4000-8000-000000000004';
const auth='Bearer example-session';
function req(body={ticket},headers={},method='POST'){
  return new Request(origin+'/functions/v1/billing-finalize',{method,
    headers:{origin,authorization:auth,'content-type':'application/json',...headers},
    body:method==='POST'?JSON.stringify(body):undefined});
}
const doc={version:2,print_layout:2,simulation:false,document_id:id,entity_id:entity,
  kind:'invoice',number:'FA-9999',issued_on:'2026-12-23',due_date:'2027-01-22',
  seller:{name:'Prestataire exemple',address:'Rue du test',siren:'000000018'},
  buyer:{name:'Client exemple',address:'Avenue du test',siren:'000000034'},
  amounts:{category:'service',net:100,tax:20,gross:120,
    lines:[{label:'Formation de contrôle',service_dates:['2026-12-23'],net:100,vat_rate:20,quantity:1,unit:'jour',
      unit_price:100,regime:'standard'}]}};
const completed={id,number:doc.number,kind:'invoice'};
const review={account_id:account,snapshot:doc,ticket,expires_at:'2099-12-31T12:00:00Z'};

test('Origin, verb, session and strictly bounded ticket only',async()=>{
  let calls=0;
  const run=createFinalizer({...config,fetchImpl:()=>{calls++;throw Error();}});
  for(const [request,code] of [
    [req({}, {origin:'https://other.example.invalid'}),403],
    [req({}, {},'GET'),405],[req({}, {authorization:''}),401],
    [req({ticket},{authorization:'Bearer example-server'}),401],
    [req({ticket,p_pdf:'uploaded'}),400],[req({ticket,p_account:account}),400],
    [req({ticket,amount:0}),400],[req({ticket:'x'.repeat(500)}),400],[req(),409],
  ]){
    const res=await run(request);
    assert.equal(res.status,code);
    assert.equal(res.headers.get('cache-control'),'private, no-store');
    assert.deepEqual(await res.json(),{error:'BILLING_ISSUE_UNCONFIRMED'});
  }
  assert.equal(calls,1);
  const preflight=await run(req({}, {},'OPTIONS'));
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  assert.equal((await createFinalizer({...config,origin:''})(req())).status,403);
});

test('No privileged request for invalid, expired or previously completed reviews',async()=>{
  for(const payload of [{...review,account_id:null},{...review,ticket:id},{...review,expires_at:'2000-01-01'},
    {...review,snapshot:{...doc,simulation:true}},{...review,snapshot:{...doc,kind:'draft'}},
    {account_id:account,completed:{...completed,unexpected:'private'}}]){
    const requests=[];
    const run=createFinalizer({...config,fetchImpl:async(path,opts)=>{
      requests.push([path,opts.headers.authorization]);
      return Response.json(payload);
    }});
    const result=await run(req());
    assert.deepEqual(requests,[[url+'/rest/v1/rpc/trainer_billing_issue',auth]]);
    if(payload.completed)assert.deepEqual(await result.json(),completed);
    else assert.equal(result.ok,false);
  }
  await assert.rejects(renderPrintInvoice({...doc,simulation:true},{issued:true}));
});

test('Only reviewed content can reach the trusted finalizer, with a rendered PDF',async()=>{
  const requests=[];
  const run=createFinalizer({...config,fetchImpl:async(path,opts)=>{
    requests.push({path,opts,params:JSON.parse(opts.body)});
    return Response.json(requests.length===1?review:completed);
  }});
  const result=await run(req());
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),completed);
  assert.equal(requests.length,2);
  const [first,second]=requests;
  assert.equal(first.opts.headers.apikey,config.anonKey);
  assert.equal(first.opts.headers.authorization,auth);
  assert.deepEqual(first.params,{p_action:'render',p_args:{p_ticket:ticket}});
  assert.equal(second.path,url+'/rest/v1/rpc/trainer_billing_finalize');
  assert.equal(second.opts.redirect,'error');
  assert.equal(second.opts.headers.authorization,'Bearer '+config.serviceKey);
  const {p_pdf,...args}=second.params;
  assert.deepEqual(args,{p_ticket:ticket,p_account:account});
  const pdf=await PDFDocument.load(Buffer.from(p_pdf,'base64'),{updateMetadata:false});
  assert.equal(pdf.getPageCount(),1);
  assert.equal(pdf.getTitle(),'Facture FA-9999');
  assert.equal(pdf.getProducer(),'Clementplane');
  const simulated=await PDFDocument.load(await renderPrintInvoice({...doc,simulation:true}),{updateMetadata:false});
  assert.equal(simulated.getProducer(),'Clementplane · recette');
});
