import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { createSuperPdpSandboxReader } from '../../services/billing/providers/superpdp-sandbox.mjs';

const company = { id: 6, env: 'sandbox' };
const invoice = { id: 81, company_id: 6, direction: 'out' };
const event = { invoice_id: 81, id: 37, status_code: 'api:uploaded', created_at: '2026-12-10T10:00:00Z' };
const band=(amount,value_percent)=>({amount,value_percent,currency_code:'EUR',date:'2026-12-17',type_code:'MEN'});
const payment=async(details,code='fr:212')=>{
  const raw={...event,status_code:code,details,status_text:'texte confidentiel',data:{reason:'interne'}};
  const result=await fixture([company,invoice,{data:[raw],has_after:false}]).read();
  return result.events[0];
};

test('encaissement partiel par taux, sans arrondi ni conservation des notes',async()=>{
  const line=band('3.01','20.0'),other=band('2.00','5.50');
  const digest=createHash('sha256').update('fr:212|EUR|MEN|2026-12-17|550:200|2000:301').digest('hex');
  for(const rows of [[line,other],[other,band('3.0100','20')]]){
    const result=await payment([{reported_data:rows,notes:[{message:'confidentiel'}]}]);
    assert.deepEqual(result,{providerEventId:37,occurredAt:event.created_at,code:'fr:212',paymentDigest:digest});
  }
  for(const changed of [[band('3.02','20'),other],[band('3.00','20'),band('2.01','5.5')],
      [band('3.01','10'),other],[line,other].map(r=>({...r,date:'2026-12-16'}))]){
    const result=await payment([{reported_data:changed}]);
    assert.match(result.paymentDigest,/^[a-f0-9]{64}$/);
    assert.notEqual(result.paymentDigest,digest);
  }
});

test('un paiement incomplet ou ambigu conserve son statut sans inventer le total de la facture',async()=>{
  const row=band('75.00','20');
  const bad=[undefined,null,[],[{}],[{reported_data:[]}],[{reported_data:[row]},{reported_data:[row]}],
    [{reported_data:[row,band('5','20.00')]}],[{reported_data:[row,{...band('4','10'),date:'2026-12-15'}]}]];
  for(const fields of [{amount:'75.001'},{amount:'0.00'},{amount:'-75.00'},{amount:75},{amount:'1e2'},
    {date:'2026-02-29'},{date:'2026-12-17T00:00Z'},{type_code:'OTHER'},{currency_code:'USD'},
    {change:true},{change_direction_code:'DE'},{value_percent:'0'},{value_percent:'20.009'},{value_percent:null}]){
    bad.push([{reported_data:[{...row,...fields}]}]);
  }
  for(const details of bad){
    const result=await payment(details);
    assert.deepEqual(result,{providerEventId:37,occurredAt:event.created_at,code:'fr:212',paymentDigest:null});
  }
  assert.equal(Object.hasOwn(await payment([{reported_data:[row]}],'fr:211'),'paymentDigest'),false);
});

function fixture(responses) {
  const calls = [];
  const reader = createSuperPdpSandboxReader({
    expectedCompanyId: company.id,
    getAccessToken: async () => 'fiction',
    request: async (url, options) => {
      assert.equal(options.method, 'GET');
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      assert.equal(new URL(url).origin, 'https://api.superpdp.tech');
      calls.push(new URL(url));
      const body = responses[calls.length - 1];
      assert.ok(body, 'unexpected request');
      return Response.json(body);
    },
  });
  return { calls, reader, read: options => reader.readDocumentEvents({providerDocumentId:81, ...options}) };
}

test('reads events for the bound sandbox company, preserving codes and cursor', async () => {
  const f = fixture([company,invoice,{data:[event],has_after:true}]);
  assert.deepEqual(await f.read({afterId:32}),{
    events:[{providerEventId:37,code:'api:uploaded',occurredAt:event.created_at}],nextCursor:37,
  });
  assert.equal(f.calls[2].searchParams.get('starting_after_id'),'32');
  assert.equal(f.calls[2].searchParams.get('invoice_id'),'81');
});

test('refuses production, unclassified and unrelated companies before document access', async () => {
  for (const identity of [{...company,env:'production'}, {id:6}, {...company,id:9}]) {
    const f = fixture([identity]);
    await assert.rejects(f.read(),/SANDBOX_IDENTITY/);
    assert.equal(f.calls.length,1);
  }
});

test('checks issuer and outgoing document before fetching events', async () => {
  for (const mismatch of [{...invoice,company_id:8},{...invoice,id:82},{...invoice,direction:'in'}]) {
    const f = fixture([company,mismatch]);
    await assert.rejects(f.read(),/DOCUMENT_UNAVAILABLE/);
    assert.equal(f.calls.length,2);
  }
});

test('rejects inconsistent pagination and events; terminal empty page is legitimate', async () => {
  for (const page of [{data:[],has_after:true},{data:[event,event],has_after:false},
    {data:[{...event,invoice_id:82}],has_after:false},{data:[event],has_after:'false'}]) {
    await assert.rejects(fixture([company,invoice,page]).read(),/INVALID_(PAGE|EVENT)/);
  }
  assert.deepEqual(await fixture([company,invoice,{data:[],has_after:false}]).read(),{events:[],nextCursor:null});
});

test('validates input before requesting credentials and transport', async () => {
  const f = fixture([]);
  await assert.rejects(f.read({providerDocumentId:-1}),/INVALID_CURSOR_OR_DOCUMENT/);
  await assert.rejects(f.read({afterId:'17'}),/INVALID_CURSOR_OR_DOCUMENT/);
  assert.equal(f.calls.length,0);
});

test('synchronise les statuts par pages durables et reprend après interruption sans soumission', async()=>{
  const ref='c206debe-f011-476b-adc0-e3508b693212';
  const doc={...invoice,external_id:ref};
  const page={data:[event],has_after:true};
  const end={data:[{...event,id:38,status_code:'api:rejected'}],has_after:false};
  const log=[],calls=[];
  let fail=true;
  const provider=createSuperPdpSandboxReader({
    expectedCompanyId:company.id,getAccessToken:async()=>'fiction',
    request:async(url,options)=>{
      assert.equal(options.method,'GET');
      const target=new URL(url);
      if(target.pathname.endsWith('/companies/me'))return Response.json(company);
      if(target.pathname.endsWith('/invoices/81'))return Response.json(doc);
      const cursor=Number(target.searchParams.get('starting_after_id'));
      calls.push(cursor);
      if(cursor===37&&fail)throw new Error('coupure');
      return Response.json(cursor===0?page:end);
    },
  });
  const sync=(afterId,externalId=ref)=>provider.syncDocumentEvents({
    providerDocumentId:81,externalId,afterId,
    savePage:async item=>{ log.push(item);return item.events.at(-1).providerEventId; },
  });
  await assert.rejects(sync(0),/coupure/);
  assert.equal(log.length,1);
  assert.equal(log[0].afterId,0);
  assert.equal(log[0].companyId,company.id);
  assert.equal(log[0].externalId,ref);
  assert.equal(log[0].hasMore,true);
  fail=false;
  assert.deepEqual(await sync(37),{afterId:38,hasMore:false});
  assert.deepEqual(calls,[0,37,37]);
  assert.deepEqual(log.flatMap(p=>p.events.map(e=>e.code)),['api:uploaded','api:rejected']);
  assert.equal(log[1].hasMore,false);
  await assert.rejects(sync(0,ref.replace('c20','a20')),/DOCUMENT_UNAVAILABLE/);
  assert.equal(calls.length,3);
});

test('une limite de pages ne vaut pas fin de lecture, même après validation',async()=>{
  const externalId='c206debe-f011-476b-adc0-e3508b693212';
  const f=fixture([company,{...invoice,external_id:externalId},
    {data:[{...event,status_code:'api:validated'}],has_after:true}]);
  const pages=[];
  const result=await f.reader.syncDocumentEvents({providerDocumentId:81,externalId,maxPages:1,
    savePage:async item=>{pages.push(item);return item.events.at(-1).providerEventId;}});
  assert.deepEqual(result,{afterId:37,hasMore:true});
  assert.equal(pages[0].hasMore,true);
});

test('refuse un événement vide et arrête la lecture si le journal ne confirme pas la page',async()=>{
  for(const status_code of ['','  ','x'.repeat(121),'delivered\n','fr:2\t03']){
    await assert.rejects(fixture([company,invoice,{data:[{...event,status_code}],has_after:false}]).read(),/INVALID_EVENT/);
  }
  const ref='dff56bc1-1b2c-4c33-9b41-8ce9a23a294f';
  const source=fixture([company,{...invoice,external_id:ref},{data:[event],has_after:true}]);
  await assert.rejects(source.reader.syncDocumentEvents({
    providerDocumentId:81,externalId:ref,savePage:async()=>0,
  }),/CHECKPOINT/);
  assert.equal(source.calls.length,3);
});

test('suivi périodique cloisonné, borné et sans dépôt, même après erreur',async()=>{
  const {watchSandbox,refreshSandboxBatch}=await import('../../services/billing/sandbox-dispatch.mjs');
  const entity='33333333-3333-4333-8333-333333333330',id=n=>entity.slice(0,-1)+n;
  const rows=[1,2,3].map(n=>({document_id:id(n)}));
  const scans=[],reads=[];
  let opened=0,closed=0,tokens=0;
  const openClient=()=>({
    host:'127.0.0.1',user:'fixture_owner',database:'postgres',
    connect:async()=>{opened++;},end:async()=>{closed++;},
    query:async(sql,params)=>{
      if(sql.includes('from billing.sandbox_attempts')){
        scans.push(params);
        return {rows:params[2]?rows.slice(2):rows};
      }
      assert.equal(params[0],entity);
      const n=Number(params[1].slice(-1));
      const value=sql.includes('sandbox_dispatch_context')?
        {companyId:n===3?8:6,externalId:id(n),state:'submitted',providerDocumentId:n}:
        sql.includes('begin_sandbox_sync')?{runId:id(n),afterId:0}:true;
      return {rows:[{value}]};
    },
  });
  const options={entity,companyId:6,openClient,limit:2,allowDeposit:true,
    getAccessToken:async()=>{tokens++;return 'fiction';},
    request:async(target,options)=>{
      const url=new URL(target);
      reads.push([url.pathname,options.method]);
      if(url.pathname.endsWith('/1'))throw Error('private');
      if(url.pathname.endsWith('/me'))return Response.json(company);
      if(url.pathname.endsWith('/2'))return Response.json({...invoice,id:2,external_id:id(2)});
      return Response.json({data:[],has_after:false});
    }};
  const result=await refreshSandboxBatch(options);
  assert.deepEqual(result,{complete:1,pending:0,failed:1,next:id(2)});
  assert.deepEqual(await refreshSandboxBatch({...options,cursor:result.next}),{complete:0,pending:0,failed:1,next:null});
  assert.deepEqual(scans,[[entity,6,null,3],[entity,6,id(2),3]]);
  assert.equal(tokens,2);
  assert.equal(closed,opened);
  assert.ok(reads.every(([,method])=>method==='GET'));
  for(const change of [{companyId:0},{limit:51},{cursor:'oops'},{entity:''},
    {openClient:()=>({...openClient(),host:'example.invalid'})}])
    await assert.rejects(refreshSandboxBatch({...options,...change}),/BILLING_/);
  const control=new AbortController();
  const watcher=watchSandbox({...options,signal:control.signal});
  assert.deepEqual((await watcher.next()).value,result);
  const waiting=watcher.next();
  control.abort();
  assert.ok((await waiting).done);
  assert.equal(scans.length,3);
});

test('le lecteur est limité aux statuts et refuse les réponses HTTP partielles ou redirigées',async()=>{
  for(const at of [0,1,2])for(const override of [
    {status:206},{headers:new Headers({'Content-Range':'bytes 0-19/98'})},{redirected:true},
  ]){
    const inputs=[company,invoice,{data:[event],has_after:false}];
    let index=0;
    const reader=createSuperPdpSandboxReader({expectedCompanyId:6,getAccessToken:async()=>'fiction',
      request:async()=>{
        const i=index++;
        return {ok:true,status:200,headers:new Headers(),json:async()=>inputs[i],...(i===at?override:{})};
      }});
    assert.equal(reader.submitInvoice,undefined);
    assert.ok(Object.isFrozen(reader));
    await assert.rejects(reader.readDocumentEvents({providerDocumentId:81}),/RESPONSE/);
    assert.equal(index,at+1);
  }
});

test('la date et le code des retours sont vérifiés avant tout enregistrement de page',async()=>{
  const ref='c206debe-f011-476b-adc0-e3508b693212';
  for(const bad of [{created_at:'2026-02-29T04:00:00Z'},{created_at:'2026-11-31T12:00:00+01:00'},
    {created_at:'2026-12-17T24:00:00Z'},{created_at:'17 Dec 2026 10:00:00Z'},
    {created_at:'2026-01-01T04:00:00+23:56'},{status_code:'fr:212 '},{status_code:' fr:213'}]){
    const f=fixture([company,{...invoice,external_id:ref},
      {data:[event,{...event,id:38,...bad}],has_after:false}]);
    let saves=0;
    await assert.rejects(f.reader.syncDocumentEvents({providerDocumentId:81,externalId:ref,
      savePage:async()=>{saves++;return 38;}}),/INVALID_EVENT/);
    assert.equal(saves,0);
  }
  for(const created_at of ['2026-12-17T06:56:46.958008Z','2028-02-29T17:56:46+01:00']){
    const f=fixture([company,invoice,{data:[{...event,created_at}],has_after:false}]);
    assert.equal((await f.read()).events[0].occurredAt,created_at);
  }
});

test('une page vide après une promesse de suite ne clôt pas la lecture',async()=>{
  const ref='c206debe-f011-476b-adc0-e3508b693212';
  const doc={...invoice,external_id:ref};
  const source=fixture([company,doc,{data:[event],has_after:true},company,doc,{data:[],has_after:false}]);
  const saved=[];
  await assert.rejects(source.reader.syncDocumentEvents({providerDocumentId:81,externalId:ref,
    savePage:async p=>{saved.push(p);return p.events.at(-1).providerEventId;}}),/INCOMPLETE/);
  assert.equal(saved.length,1);
  assert.equal(saved[0].hasMore,true);
});

test('arrêter le suivi interrompt la lecture en cours sans valider le journal ni passer à une autre pièce',async()=>{
  const {watchSandbox}=await import('../../services/billing/sandbox-dispatch.mjs');
  const controller=new AbortController(),entity='f300ffdf-20dc-42fe-a171-5884666aed00';
  const sql=[],requests=[];
  let closed=0,interrupted=false;
  const openClient=()=>({
    host:'127.0.0.1',database:'postgres',user:'fixture_owner',connect:async()=>{},end:async()=>{closed++;},
    query:async query=>{
      sql.push(query);
      if(query.includes('from billing.sandbox_attempts'))return {rows:[{document_id:entity},{document_id:entity.slice(0,-1)+'1'}]};
      if(query.includes('sandbox_dispatch_context'))return {rows:[{value:{state:'submitted',externalId:entity,companyId:6,providerDocumentId:81}}]};
      return {rows:[{value:{runId:entity,afterId:0}}]};
    },
  });
  const session=watchSandbox({entity,companyId:6,signal:controller.signal,openClient,getAccessToken:async()=>'fiction',
    request:async(url,options)=>{
      requests.push(options.method);
      controller.abort();
      interrupted=options.signal.aborted;
      options.signal.throwIfAborted();
      return Response.json(company);
    }});
  assert.equal((await session.next()).done,true);
  assert.equal(interrupted,true);
  assert.deepEqual(requests,['GET']);
  assert.equal(closed,2);
  assert.equal(sql.filter(q=>q.includes('begin_sandbox_sync')).length,1);
  assert.ok(!sql.some(q=>/finish_sandbox_sync|claim_sandbox_attempt|save_sandbox_page/.test(q)));
});
