import assert from 'node:assert/strict';
import test from 'node:test';
import {activeAddresses,eligibleRecipient,fixtureChoices} from '../../services/billing/recipient-directory.mjs';
import {createRecipientReader} from '../../services/billing/providers/superpdp-directory.mjs';

const siren='000000010',ctx={actor:'owner',session:'session',entity:'a',siren};
const row=(suffix='',active=true)=>({
  company:{number:siren,formal_name:'Nom du client',city:'Ville'},identifier:'0225:'+siren+suffix,is_active:active
});
const data=[row('_FORMATION'),row('_ARCHIVES',false),row('_COMPTA')];
const active=[siren+'_COMPTA',siren+'_FORMATION'];
const reader=(request,authorize=async()=>true)=>createRecipientReader({authorize,request});

test('Annuaire du destinataire · une lecture du SIREN, aucun secret ni donnée client superflue',async()=>{
  let calls=0;
  const read=reader(async(url,init)=>{
    ++calls;
    assert.equal(url,'https://api.superpdp.tech/v1.beta/french_directory/entries?number=000000010');
    assert.equal(init.redirect,'error');assert.equal(init.method,'GET');assert.equal(init.cache,'no-store');
    assert.equal(init.credentials,'omit');assert.deepEqual(init.headers,{Accept:'application/json'});
    assert.ok(!init.body);return Response.json({data});
  });
  assert.deepEqual(await read(ctx),{entity:'a',siren,addresses:active});
  assert.equal(calls,1);
});
test('Annuaire · adresse unique, absence, inactivité et services distincts, sans préfixe 0225 dupliqué',()=>{
  assert.deepEqual(activeAddresses(siren,{data:[row()]}),[siren]);
  assert.deepEqual(activeAddresses(siren,{data:[]}),[]);
  assert.deepEqual(activeAddresses(siren,{data:[row('',false)]}),[]);
  assert.deepEqual(activeAddresses(siren,{data:data.toReversed()}),active);
  const scope={simulation:true,entity:'a',siren,known:true,data};
  assert.deepEqual(fixtureChoices('a',siren,scope),{known:true,addresses:active});
  for(const delta of [{entity:'b'},{siren:'000000011'},{simulation:false},{known:false}]){
    assert.throws(()=>fixtureChoices('a',siren,{...scope,...delta}));
  }
});
test('Une seule entrée ambiguë, hors client ou incompréhensible bloque toute suggestion',()=>{
  for(const bad of [{...row(),company:{number:'000000011'}},{...row(),identifier:'0225:000000011'},
    {...row(),identifier:'0088:'+siren},row('_replyto'),row('@test'),row('/test'),row(' '),row('_COMPTA'),row('_X','false'),null]){
    assert.throws(()=>activeAddresses(siren,{data:[...data,bad]}));
  }
  for(const patch of [{has_more:true},{has_after:true},{has_before:true},{count:4},{data:null}]){
    assert.throws(()=>activeAddresses(siren,{data,...patch}));
  }
});
test('Une recherche interdite, un SIREN malformé ou une recherche annulée ne part pas',async()=>{
  let calls=0;
  const read=reader(()=>{calls++;});
  for(const number of [10,'123','000000010&limit=1',' 000000010',null]){
    await assert.rejects(read({...ctx,siren:number}),/DIRECTORY_SCOPE/);
  }
  await assert.rejects(reader(()=>{calls++;},async()=>false)(ctx),/DIRECTORY_SCOPE/);
  await assert.rejects(read({...ctx,signal:AbortSignal.abort()}));
  assert.equal(calls,0);
  assert.ok(eligibleRecipient({siren,country:'FR',category:'business'}));
  for(const change of [{siren:'123456789'},{country:'BE'},{category:'public'},{category:'individual'}]){
    assert.equal(eligibleRecipient({siren,country:'FR',category:'business',...change}),false);
  }
});
test('Retrait d’un pilote pendant la lecture et changement de session · aucun résultat transmis',async()=>{
  let reads=0;
  const read=reader(async()=>Response.json({data}),({session,entity})=>session==='session'&&entity==='a'&&++reads===1);
  await assert.rejects(read(ctx),/DIRECTORY_SCOPE/);
  assert.equal(reads,2);
  await assert.rejects(read({...ctx,session:'autre'}),/DIRECTORY_SCOPE/);
});
test('Coupure, redirection et réponses illisibles ne valent jamais une absence d’adresse',async()=>{
  for(const response of [()=>{throw Error('détail confidentiel');},()=>new Response('erreur',{status:503}),
    ()=>new Response('{}'),()=>Response.json({data:[]},{status:206}),
    ()=>new Response('x'.repeat(1048577),{headers:{'content-type':'application/json'}}),
    ()=>({status:200,redirected:true}),()=>Response.json({data,has_more:true})]){
    let calls=0;const read=reader(async()=>{calls++;return response()});
    await assert.rejects(read(ctx),{message:'BILLING_DIRECTORY_UNAVAILABLE'});
    assert.equal(calls,1);
  }
  const controller=new AbortController();
  const read=reader(async()=>{controller.abort();return Response.json({data});});
  await assert.rejects(read({...ctx,signal:controller.signal}),/DIRECTORY_INTERRUPTED/);
});

test('Adresses de routage · établissement, suffixe complet et doublons de casse',()=>{
  const long='_'+'B'.repeat(100);
  const establishment='_00000001012345_SITE_2';
  for(const suffix of [long,establishment,'_service','_A']){
    assert.deepEqual(activeAddresses(siren,{data:[row(suffix)]}),[siren+suffix]);
  }
  for(const bad of [row('_compta'),row('_'),row(long+'C'),row('AUTRE'),row('0'),row('_X.Y'),
    row('_X-Y'),row('_RePLyTo'),{...row('_ABC'),is_replyto:true},{...row('_ABC'),is_replyto:'false'}]){
    assert.throws(()=>activeAddresses(siren,{data:[...data,bad]}),/DIRECTORY_UNVERIFIED/);
  }
});
