import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRecipientService,createPublicDirectoryTrial,publicExample} from '../../services/billing/recipient-service.mjs';

const actor=randomUUID(),session=randomUUID(),entity=randomUUID(),customer=randomUUID(),document=randomUUID();
const current={actor,session,entity,customer,revision:1,siren:publicExample};
const targets=[publicExample,publicExample+'_85332291500010'];
const reply=(addresses=targets)=>Response.json({data:addresses.map(value=>({
  company:{number:publicExample,formal_name:'Nom privé',address:'Rue de test'},
  identifier:'0225:'+value,is_active:true,
}))});
function db(first=current,second=first){
  const calls=[];
  return {calls,rpc(name,args){
    calls.push({name,args});
    return {abortSignal:async signal=>{
      signal.throwIfAborted();return {data:calls.length===1?first:second};
    }};
  }};
}
const permit=()=>true;
test('Annuaire du client enregistré · seule la base autorisée détermine le numéro recherché',async()=>{
  for(const [addresses,state] of [[targets,'choose'],[[publicExample],'single'],[[],'missing']]){
    const billing=db();
    let count=0;
    const check=createRecipientService({billing,permit,request:async(url,init)=>{
      count++;
      assert.equal(url,'https://api.superpdp.tech/v1.beta/french_directory/entries?number=853322915');
      assert.equal(init.method,'GET');assert.deepEqual(init.headers,{Accept:'application/json'});
      assert.equal(init.credentials,'omit');assert.equal(init.body,undefined);
      return reply(addresses);
    }});
    assert.deepEqual(await check({entity,customer,siren:'000000111',actor:'autre',session:'autre'}),
      {entity,customer,revision:1,siren:publicExample,addresses,state});
    assert.equal(count,1);
    assert.deepEqual(billing.calls,Array(2).fill({name:'recipient_scope',
      args:{p_entity:entity,p_customer:customer,p_document:null}}));
  }
});
test('Une recherche refusée par le serveur ou hors périmètre ne quitte jamais Clementplane',async()=>{
  let calls=0;
  const request=async()=>{calls++;return reply();};
  for(const data of [null,{...current,session:''},{...current,siren:'12'},{...current,revision:0},
    {...current,customer:randomUUID()},{...current,entity:randomUUID()},{...current,document}]){
    const read=createRecipientService({billing:db(data),permit,request});
    await assert.rejects(read({entity,customer}),/BILLING_DIRECTORY_SCOPE/);
  }
  const read=createRecipientService({billing:db(),permit:async()=>false,request});
  for(const arg of [{entity,customer},{entity,document,customer},{entity},{entity:'',customer}]){
    await assert.rejects(read(arg),/BILLING_DIRECTORY_SCOPE/);
  }
  assert.equal(calls,0);
});
test('La liaison publique est limitée à la fiche témoin désignée, même avec une session valide',async t=>{
  let calls=0;
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    ++calls;assert.equal(url,'https://api.superpdp.tech/v1.beta/french_directory/entries?number=853322915');
    assert.equal(init.method,'GET');return reply();
  });
  for(const patch of [{siren:'000000010'},{siren:'999999999'},{entity:randomUUID()},{customer:randomUUID()}]){
    const record={...current,...patch};
    const read=createPublicDirectoryTrial({billing:db(record),entity,customer});
    await assert.rejects(read({entity:record.entity,customer:record.customer}),/BILLING_DIRECTORY_SCOPE/);
  }
  assert.equal(calls,0);
  assert.equal((await createPublicDirectoryTrial({billing:db(),entity,customer})({entity,customer})).state,'choose');
  assert.equal(calls,1);
});
test('Perte de droits, changement de fiche ou de session pendant la réponse · résultat écarté',async()=>{
  for(const patch of [{actor:randomUUID()},{session:randomUUID()},{revision:2},{siren:'000000011'},null]){
    const check=createRecipientService({billing:db(current,patch&&{...current,...patch}),permit,request:async()=>reply()});
    await assert.rejects(check({entity,customer}),/BILLING_DIRECTORY_SCOPE/);
  }
  let checks=0;
  const check=createRecipientService({billing:db(),permit:()=>++checks===1,request:async()=>reply()});
  await assert.rejects(check({entity,customer}),/BILLING_DIRECTORY_SCOPE/);
});
test('Pièce numérotée · vérifier uniquement le service figé, sans substitution ni réécriture',async()=>{
  const record={actor,session,entity,document,revision:2,siren:publicExample,endpoint:publicExample+'_FORMATION'};
  for(const [rows,active] of [[[record.endpoint],true],[[publicExample+'_formation'],true],[targets,false],[[],false]]){
    const read=createRecipientService({billing:db(record),permit,request:async()=>reply(rows)});
    assert.deepEqual(await read({entity,document}),{entity,document,revision:2,active});
  }
  const changed=createRecipientService({billing:db(record,{...record,endpoint:publicExample}),permit,request:async()=>reply()});
  await assert.rejects(changed({entity,document}),/BILLING_DIRECTORY_SCOPE/);
});
test('Limite et réponse partielle · ne pas relancer automatiquement ni conclure à une adresse absente',async()=>{
  for(const [response,error] of [[new Response(null,{status:429}),/DIRECTORY_LIMIT/],
    [Response.json({data:[]},{headers:{'content-range':'bytes 0-5/100'}}),/DIRECTORY_UNAVAILABLE/]]){
    let calls=0;
    const read=createRecipientService({billing:db(),permit,request:async()=>{calls++;return response;}});
    await assert.rejects(read({entity,customer}),error);
    assert.equal(calls,1);
  }
});
