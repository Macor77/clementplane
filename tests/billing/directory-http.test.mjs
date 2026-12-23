import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {createServer,request} from 'node:http';
import {directoryMiddleware,directoryPath} from '../../services/billing/directory-http.mjs';
import {checkedDirectoryReply,directoryExampleNumber as siren,directoryLabel,isExample} from '../../services/billing/directory-view.mjs';

const target={entity:randomUUID(),customer:randomUUID(),revision:2};
const scope={...target,actor:randomUUID(),session:randomUUID(),siren};
const token='Bearer local.session.example';
const addresses=[siren,siren+'_85332291500010'];
const providerReply=()=>Response.json({data:addresses.map(address=>({
  identifier:'0225:'+address,is_active:true,company:{number:siren,address:'Coordonnées confidentielles'},
}))});
const result=source=>({...target,siren,source,addresses,state:'choose'});

// Hit the real HTTP parser and middleware only on a private ephemeral port.
// Intercept the provider transport in both modes, even for negative cases.
async function fixture(t,{mode='recorded',resolve=()=>({data:scope}),reply=providerReply}={}){
  const calls={rpc:[],sessions:[],public:[],recorded:[]};
  const transport=kind=>async(url,init)=>{
    calls[kind].push({url,init});
    return reply(init.signal);
  };
  t.mock.method(globalThis,'fetch',transport('public'));
  const server=createServer();
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(done=>{server.close(done);server.closeAllConnections();}));
  const port=server.address().port,origin='http://127.0.0.1:'+port;
  const middleware=directoryMiddleware({...target,port,mode,replay:transport('recorded'),
    sessionClient:authorization=>{
      calls.sessions.push(authorization);
      return {rpc(name,args){calls.rpc.push({name,args});return {abortSignal:signal=>resolve(calls.rpc.length,signal)};}};
    },
  });
  server.on('request',(req,res)=>middleware(req,res,()=>res.writeHead(404).end('{}')));
  const send=({method='POST',path=directoryPath,headers={},data=target}={})=>new Promise((resolve,reject)=>{
    const payload=typeof data==='string'?data:JSON.stringify(data);
    const req=request({hostname:'127.0.0.1',port,method,path,agent:false,
      headers:{origin,authorization:token,'content-type':'application/json','content-length':Buffer.byteLength(payload),
        'sec-fetch-site':'same-origin',...headers}},res=>{
      let body='';
      res.setEncoding('utf8');
      res.on('data',part=>{body+=part;});
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:JSON.parse(body)}));
    });
    req.on('error',reject);req.end(payload);
  });
  return {calls,send};
}

function refused(response,status){
  assert.equal(response.status,status);
  assert.deepEqual(response.body,{});
  assert.equal(response.headers['cache-control'],'private, no-store');
}

test('Relais local · origine, session, cible, méthode et taille contrôlées avant toute lecture',async t=>{
  const {send,calls}=await fixture(t);
  for(const headers of [{origin:'null'},{origin:'https://example.invalid'},{host:'example.invalid'},
    {'sec-fetch-site':'cross-site'},{cookie:'example=1'},{'content-type':'text/plain'}]){
    refused(await send({headers}),403);
  }
  for(const authorization of ['','Bearer invalide','Bearer a.b.'+'x'.repeat(8192)]){
    refused(await send({headers:{authorization}}),401);
  }
  for(const data of [{...target,customer:randomUUID()},{...target,entity:randomUUID()},
    {...target,siren},{...target,revision:0},{...target,revision:'2'}]){
    refused(await send({data}),403);
  }
  refused(await send({data:' '.repeat(513)}),413);
  refused(await send({data:'{'}),400);
  refused(await send({method:'GET',data:''}),403);
  refused(await send({path:directoryPath+'?number='+siren}),403);
  assert.equal((await send({path:'/unrelated'})).status,404);
  assert.deepEqual(calls,{rpc:[],sessions:[],public:[],recorded:[]});
});

for(const mode of ['recorded','public']){
  test('Relais local · séparation des données de session et du transport '+mode,async t=>{
    const {calls,send}=await fixture(t,{mode});
    const {status,body,headers}=await send();
    assert.equal(status,200);
    assert.deepEqual(body,result(mode));
    assert.deepEqual(checkedDirectoryReply({...target,mode},body),{known:true,addresses,source:mode});
    assert.equal(headers['cache-control'],'private, no-store');
    assert.equal(headers['cross-origin-resource-policy'],'same-origin');
    assert.equal(headers['referrer-policy'],'no-referrer');
    assert.equal(headers['x-content-type-options'],'nosniff');
    assert.deepEqual(calls.sessions,[token]);
    assert.deepEqual(calls.rpc,Array(2).fill({name:'recipient_scope',
      args:{p_entity:target.entity,p_customer:target.customer,p_document:null}}));
    assert.equal(calls.public.length+calls.recorded.length,1);
    const [{url,init}]=calls[mode];
    assert.equal(url,'https://api.superpdp.tech/v1.beta/french_directory/entries?number=853322915');
    assert.deepEqual(init.headers,{Accept:'application/json'});
    assert.equal(init.method,'GET');assert.equal(init.body,undefined);
    assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
    assert.equal(init.cache,'no-store');assert.equal(init.referrerPolicy,'no-referrer');
  });
}

test('Relais local · droits et révision relus avant de rendre les adresses',async t=>{
  let resolve=()=>({error:'privé'});
  const {send,calls}=await fixture(t,{resolve:n=>resolve(n)});
  refused(await send(),403);
  resolve=()=>({data:{...scope,revision:3}});
  refused(await send(),403);
  resolve=()=>({data:{...scope,siren:'000000010'}});
  refused(await send(),403);
  assert.equal(calls.recorded.length,0);
  resolve=n=>n===4?{data:scope}:{error:'Accès retiré'};
  refused(await send(),403);
  assert.equal(calls.recorded.length,1);
  assert.equal(calls.public.length,0);
});

test('Relais local · un deuxième clic en cours de lecture est refusé, puis le verrou est libéré',async t=>{
  const start=Promise.withResolvers(),release=Promise.withResolvers();
  const {send,calls}=await fixture(t,{reply:async()=>{
    start.resolve();await release.promise;return providerReply();
  }});
  const first=send();
  await Promise.race([start.promise,first.then(()=>assert.fail('Lecture initiale absente'))]);
  try{refused(await send(),429);}finally{release.resolve();}
  assert.deepEqual((await first).body,result('recorded'));
  assert.equal(calls.recorded.length,1);
  assert.equal((await send()).status,200);
  assert.equal(calls.recorded.length,2);
});

test('Relais local · temporisation après lecture et limitation du fournisseur, sans réponse de secours',async t=>{
  let now=Date.now(),reply=providerReply;
  t.mock.method(Date,'now',()=>now);
  const {send,calls}=await fixture(t,{mode:'public',reply:()=>reply()});
  assert.equal((await send()).status,200);
  now+=999;refused(await send(),429);
  assert.equal(calls.public.length,1);
  reply=()=>new Response('détail confidentiel',{status:429});
  now++;refused(await send(),429);
  now+=59999;refused(await send(),429);
  assert.equal(calls.public.length,2);
  now++;reply=()=>Response.json({data:[],has_more:true});
  refused(await send(),503);
  now+=1000;reply=()=>{throw Error('détail confidentiel');};
  refused(await send(),503);
  assert.equal(calls.public.length,4);
  assert.equal(calls.recorded.length,0);
});

test('Présentation · adresse de l’entreprise et établissement distincts, sans déduire le nom du service',()=>{
  assert.equal(isExample({siren}),true);
  assert.equal(isExample({siren:'000000010'}),false);
  assert.equal(directoryLabel(siren,addresses[0]),'Entreprise · SIREN 853322915');
  assert.equal(directoryLabel(siren,addresses[1]),'Établissement · SIRET 85332291500010');
  for(const suffix of ['_FORMATION','_85332291500010_SITE','_00000001000010']){
    assert.equal(directoryLabel(siren,siren+suffix),'Adresse · '+siren+suffix);
  }
  assert.throws(()=>directoryLabel(siren,siren+'_replyto'),/DIRECTORY_UNVERIFIED/);
});

test('Présentation · refus des réponses incohérentes, partielles ou attribuées à un autre client',()=>{
  const context={...target,mode:'recorded'};
  const read=patch=>checkedDirectoryReply(context,{...result('recorded'),...patch});
  for(const patch of [{entity:randomUUID()},{customer:randomUUID()},{revision:1},{source:'public'},
    {siren:'000000010'},{state:'single'},{addresses:null},{addresses:['000000010',siren]},
    {addresses:[siren+'_COMPTA',siren+'_compta']},{addresses:Array.from({length:1001},(_,i)=>siren+'_'+i)}]){
    assert.throws(()=>read(patch),/DIRECTORY_UNVERIFIED/);
  }
  for(const [state,values] of [['single',[siren]],['missing',[]]]){
    assert.deepEqual(read({state,addresses:values}),{known:true,source:'recorded',addresses:values});
  }
});
