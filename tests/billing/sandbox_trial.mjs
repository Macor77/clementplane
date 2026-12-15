// Called only by test_foundation.py, inside the disposable PostgreSQL fixture.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {runSandboxDispatch} from '../../services/billing/sandbox-dispatch.mjs';
const {Client}=createRequire(import.meta.url)('pg');
const {entity,document,companyId,mode}=JSON.parse(readFileSync(0,'utf8'));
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
  if(path==='invoices')return Response.json({has_after:false,has_before:false,data:[stub]});
  if(path==='invoices/'+providerId){
    if(url.searchParams.has('format'))return new Response(xml);
    return Response.json(stub);
  }
  assert.equal(path,'invoice_events');
  assert.equal(url.searchParams.get('invoice_id'),String(providerId));
  reads++;
  if(phase==='before')return Response.json({data:[],has_after:false});
  const after=Number(url.searchParams.get('starting_after_id'));
  const first=providerId*10;
  if(after===first&&!cut){ cut=true; throw Error('page unavailable'); }
  if(after===first+1)return Response.json({data:[],has_after:false});
  assert.ok(after===0||after===first);
  const event={id:after?first+1:first,invoice_id:providerId,
    status_code:after?(mode==='lost'?'api:rejected':'api:validated'):'api:uploaded',
    created_at:'2026-12-15T05:30:0'+(after?1:0)+'Z'};
  return Response.json({data:[event],has_after:!after});
};
const run=(allowDeposit=false)=>runSandboxDispatch({
  entity,document,openClient,request,getAccessToken:async()=>'fiction',allowDeposit,
});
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
  const resumed=await run();
  assert.equal(resumed.afterId,providerId*10+1);
  assert.equal((await run()).afterId,resumed.afterId);
  assert.equal(reads,6);
}
assert.equal(posts,1);
