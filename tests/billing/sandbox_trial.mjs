// Called only by test_foundation.py, inside the disposable PostgreSQL fixture.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {runSandboxDispatch,refreshSandboxBatch,watchSandbox} from '../../services/billing/sandbox-dispatch.mjs';
const {Client}=createRequire(import.meta.url)('pg');
const {entity,document,companyId,mode,paymentDay}=JSON.parse(readFileSync(0,'utf8'));
assert.equal(process.env.PGHOST,'127.0.0.1');
assert.equal(process.env.PGUSER,'fixture_owner');
const openClient=()=>new Client();
const providerId=mode==='refused'?211:mode==='lost'?212:213;
const stub={id:providerId,direction:'out',company_id:companyId};
let xml,posts=0,reads=0,cut=false,phase='before';
const urls=[];
const request=async(target,options)=>{
  const url=new URL(target),path=url.pathname.slice('/v1.beta/'.length);
  urls.push(path);
  if(path==='companies/me')return Response.json({env:'sandbox',id:companyId});
  if(options.method==='POST'){
    assert.equal(path,'invoices');
    ++posts;
    stub.external_id=url.searchParams.get('external_id');
    xml=options.body;
    if(mode==='refused')return new Response(null,{status:400});
    if(mode==='lost')throw Error('interruption');
    return Response.json(stub);
  }
  if(path==='invoices')return Response.json({has_after:false,has_before:false,count:1,data:[stub]});
  if(path==='invoices/'+providerId){
    if(url.searchParams.has('format'))return new Response('<?xml version="1.0" encoding="UTF-8"?>\n'+xml);
    return Response.json(stub);
  }
  assert.equal(path,'invoice_events');
  assert.equal(url.searchParams.get('invoice_id'),String(providerId));
  reads++;
  if(phase==='before'||phase==='empty')return Response.json({data:[],has_after:false});
  if(phase==='offline')throw Error('offline before first page');
  const after=Number(url.searchParams.get('starting_after_id'));
  const first=providerId*10;
  if(after===first&&!cut){ cut=true; throw Error('page unavailable'); }
  const codes=mode==='lost'?['api:validated','fr:213']:['api:uploaded','fr:200','fr:201','fr:202','fr:203'];
  if(mode==='payment')codes.push('fr:212');
  const last=first+codes.length-1;
  if(after===last)return Response.json({data:[],has_after:false});
  assert.ok(after===0||after===first);
  const events=codes.map((code,i)=>({id:first+i,invoice_id:providerId,status_code:code,
    created_at:(mode==='payment'?paymentDay:'2026-12-15')+'T05:30:0'+i+'Z'}));
  if(mode==='payment')events.at(-1).details=[{notes:[{message:'NEVER_PERSIST_THIS_NOTE'}],reported_data:[
    {date:paymentDay,amount:'75.00',value_percent:'20.0',type_code:'MEN',currency_code:'EUR'},
  ]}];
  return Response.json({data:after?events.slice(1):events.slice(0,1),has_after:!after});
};
const run=(allowDeposit=false)=>runSandboxDispatch({
  entity,document,openClient,request,getAccessToken:async()=>'fiction',allowDeposit,
});
async function checkHistory(expected) {
  const db=openClient();
  await db.connect();
  try{
    const result=await db.query('select complete from billing.sandbox_syncs where entity_id=$1 and document_id=$2',[entity,document]);
    assert.deepEqual(result.rows,[{complete:expected}]);
  }finally{await db.end();}
}
const refresh={entity,companyId,openClient,request,getAccessToken:async scope=>{
  assert.deepEqual(scope,{entity,companyId});
  return 'fiction';
}};
const empty={complete:0,pending:0,failed:0,next:null};
assert.deepEqual(await refreshSandboxBatch({...refresh,companyId:companyId+1}),empty);
if(mode==='normal'||mode==='payment')assert.deepEqual(await refreshSandboxBatch(refresh),empty);
assert.equal((await run()).state,'not_requested');
assert.equal(urls.length,0);
const first=await run(true);
assert.equal(posts,1);
assert.match(xml,mode==='lost'?/<CreditNote /:/<Invoice /);
if(mode==='refused'){
  assert.equal(first.state,'rejected');
  const before=urls.length;
  assert.equal((await run(true)).state,'rejected');
  assert.equal(urls.length,before);
}else{
  if(mode==='lost'){
    assert.equal(first.state,'reconciliation_required');
    assert.equal((await run()).state,'submitted');
  }else assert.equal(first.state,'submitted');
  assert.equal(reads,1);
  // A quiet inbox must still preserve the provider id before any event exists.
  assert.equal((await run(true)).afterId,0);
  assert.equal(urls.filter(path=>path==='invoices').length,mode==='lost'?2:1);
  phase='events';
  await assert.rejects(run(),/page unavailable/);
  await checkHistory(false);
  phase='empty';
  await assert.rejects(run(),/BILLING_SANDBOX_INCOMPLETE/);
  await checkHistory(false);
  phase='events';
  const resumed=await run();
  assert.equal(resumed.afterId,providerId*10+(mode==='lost'?1:mode==='payment'?5:4));
  await checkHistory(true);
  phase='offline';
  if(mode==='lost')await assert.rejects(run(),/offline before first page/);
  else assert.deepEqual(await refreshSandboxBatch(refresh),{...empty,failed:1});
  await checkHistory(false);
  phase='events';
  if(mode==='lost')assert.equal((await run()).afterId,resumed.afterId);
  else{
    const stop=new AbortController();
    const subscription=watchSandbox({...refresh,signal:stop.signal});
    assert.deepEqual((await subscription.next()).value,{...empty,complete:1});
    stop.abort();
    assert.equal((await subscription.next()).done,true);
  }
  await checkHistory(true);
  assert.equal(reads,8);
}
assert.equal(posts,1);
