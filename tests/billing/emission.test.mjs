import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {runSandboxTrial,trialJournal} from '../../services/billing/providers/superpdp-trial.mjs';

const seller={companyId:7,clientId:'A',clientSecret:'secret-A'};
const buyer={companyId:8,clientId:'B',clientSecret:'secret-B'};
const number=i=>'CP-API-261216-'+i;
const digest=s=>createHash('sha256').update(s).digest('hex');
function piece(n) {
  const root=n===1?'Invoice':'CreditNote';
  const party=(side,id)=>'<cac:Accounting'+side+'Party><cac:Party><cbc:EndpointID schemeID="0225">315143296_'+id+'</cbc:EndpointID></cac:Party></cac:Accounting'+side+'Party>';
  const xml='<'+root+' xmlns="urn:oasis:names:specification:ubl:schema:xsd:'+root+'-2" xmlns:cbc="urn:cbc" xmlns:cac="urn:cac">'+
    '<cbc:ID>'+number(n)+'</cbc:ID><cbc:IssueDate>2026-12-16</cbc:IssueDate><cbc:'+root+'TypeCode>'+(n===1?380:381)+'</cbc:'+root+'TypeCode>'+
    '<cbc:Note>Simulation Clementplane</cbc:Note><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>'+
    (n===2?'<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>'+number(1)+'</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>':'')+
    party('Supplier',7)+party('Customer',8)+'<cbc:TaxInclusiveAmount currencyID="EUR">300.00</cbc:TaxInclusiveAmount></'+root+'>';
  return {xml,sha256:digest(xml)};
}
const documents={invoice:piece(1),credit:piece(2)};
function fixture(change={}){
  const copies=[],posts=[],calls=[],locks=new Set();
  const claimOnce=async ({externalId})=>{
    if(locks.has(externalId))return false;
    locks.add(externalId);return true;
  };
  const request=async(target,options)=>{
    const u=new URL(target),path=u.pathname;
    calls.push({path,method:options.method,redirect:options.redirect,origin:u.origin});
    if(path==='/oauth2/token')return Response.json({access_token:'token-'+new URLSearchParams(options.body).get('client_id')});
    const out=options.headers.Authorization==='Bearer token-A';
    if(!out&&options.headers.Authorization!=='Bearer token-B')throw Error('wrong party');
    const company_id=out?7:8,direction=out?'out':'in';
    if(path.endsWith('/companies/me')) return Response.json({id:company_id,env:!out&&change.live?'production':'sandbox',
      formal_name:out?'Burger Queen':change.name??'Tricatel'});
    if(options.method==='POST'){
      posts.push({target,body:options.body,company_id});
      if(change.refuse || (change.refuseCredit&&posts.length===2))return new Response(null,{status:400});
      if(change.timeout)throw Error('simulated secret-A');
      const credit=options.body.includes('<CreditNote '),numberOfDoc=credit?2:1;
      const doc={id:credit?21:11,company_id,direction,external_id:u.searchParams.get('external_id'),
        en_invoice:{number:number(numberOfDoc),type_code:credit?381:380,currency_code:'EUR',totals:{total_with_vat:'300.00'},
          preceding_invoice_references:credit?[{reference:number(1)}]:[]}};
      copies.push(doc);
      if(!change.delay)copies.push({...doc,id:doc.id+1,company_id:8,direction:'in',external_id:null});
      if(change.lost)throw Error('lost receipt');
      return Response.json(change.conflict?{...doc,id:910}:doc);
    }
    if(path.endsWith('/invoices')){
      if(u.searchParams.get('direction')!==direction)throw Error('wrong list');
      if(u.searchParams.get('expand[]')!=='en_invoice')throw Error('missing fields');
      if(change.broken)throw Error('lookup unavailable');
      const records=copies.filter(c=>c.direction===direction);
      const after=Number(u.searchParams.get('starting_after_id'));
      const data=records.filter(c=>c.id>after).slice(0,1).map(doc=>change.unexpanded||change.blanks?.[doc.id]>0?
        {id:doc.id,company_id,direction,external_id:doc.external_id}:doc);
      return Response.json({data,count:records.length+(change.moving?1:0),has_before:after>0,has_after:records.some(r=>r.id>data[0]?.id)});
    }
    const events=path.endsWith('/invoice_events');
    const id=Number(events?u.searchParams.get('invoice_id'):path.split('/').pop());
    const doc=copies.find(c=>c.id===id&&c.company_id===company_id);
    if(!doc)throw Error('unknown');
    if(events){
      const codes=out?['fr:200','fr:201','fr:203','fr:202']:['fr:202','fr:203'];
      if(change.incomplete)codes.pop();
      if(change.rejected&&out)codes.push('fr:213');
      if(change.signal&&out)codes.push(change.signal);
      return Response.json({data:codes.map((status_code,i)=>({invoice_id:id,id:i+1,status_code,created_at:'2026-12-16T08:30:45Z'})),has_after:false});
    }
    if(u.searchParams.has('format')){
      return new Response('<?xml version="1.0" encoding="UTF-8"?>'+(out?'\n':'')+
        (id<20?documents.invoice:documents.credit).xml+(change.modified&&!out?' ':''));
    }
    if(change.blanks?.[id]>0 || change.detailOnly?.[id]>0){
      (change.blanks??change.detailOnly)[id]--;
      return Response.json({...doc,en_invoice:null});
    }
    return Response.json(change.invalidDetail?{...doc,company_id:100}:doc);
  };
  const run=(opts={})=>runSandboxTrial({seller,buyer,request,documents,claimOnce,allowDeposit:true,wait:async()=>{},...opts});
  return {run,posts,copies,calls,locks};
}

test('la lecture seule, l’identité et les deux empreintes précèdent tout dépôt',async()=>{
  for(const change of [{live:true},{name:'Autre'},{moving:true},{}]){
    const f=fixture(change);
    if(change.live||change.name||change.moving)await assert.rejects(f.run());
    else{
      assert.notEqual((await f.run({allowDeposit:undefined})).state,'verified');
      await assert.rejects(f.run({documents:{...documents,credit:{...documents.credit,xml:documents.credit.xml+' '}}}));
      await assert.rejects(f.run({seller:buyer,buyer:seller}));
    }
    assert.equal(f.posts.length,0);assert.equal(f.locks.size,0);
  }
});
test('facture puis avoir intégral, réception des quatre copies, reprise sur un autre poste sans nouvel envoi',async()=>{
  const f=fixture();
  const res=await f.run();
  assert.equal(res.state,'verified');assert.deepEqual(res.forms,['xml-lf','xml','xml-lf','xml']);
  assert.deepEqual(f.posts.map(p=>p.body),[documents.invoice.xml,documents.credit.xml]);
  assert.ok(f.posts.every(p=>p.company_id===7&&new URL(p.target).searchParams.get('processing_rule')==='B2B'));
  assert.ok(f.calls.every(c=>c.origin==='https://api.superpdp.tech'&&c.redirect==='error'));
  assert.equal(f.locks.size,2);
  assert.equal((await f.run({claimOnce:async()=>{throw Error('remote already present')}})).state,'verified');
  assert.equal(f.posts.length,2);
});
test('les réponses perdues déclenchent une consultation, jamais un deuxième dépôt',async()=>{
  const f=fixture({lost:true});
  assert.equal((await f.run()).state,'verified');
  assert.equal(f.posts.length,2);
  const blind=fixture({timeout:true});
  for(let i=0;i<2;i++)assert.notEqual((await blind.run()).state,'verified');
  assert.equal(blind.posts.length,1);
});
test('ni avoir ni deuxième facture après refus, rejet, historique incomplet, réception absente ou original modifié',async()=>{
  for(const change of [{refuse:true},{rejected:true},{incomplete:true},{delay:true},{modified:true}]){
    const f=fixture(change);
    for(let i=0;i<2;i++){
      if(change.modified)await assert.rejects(f.run(),/ORIGINAL/);
      else assert.notEqual((await f.run()).state,'verified');
    }
    assert.equal(f.posts.length,1);assert.equal(f.locks.size,1);
  }
});
test('les doublons, les références discordantes et les réceptions orphelines ferment le dépôt',async()=>{
  for(const wrong of ['duplicate','reference','orphan','onlyCredit']){
    const f=fixture();
    await f.run();
    if(wrong==='duplicate')f.copies.push({...f.copies[0],id:99});
    if(wrong==='reference')f.copies[0].external_id='different';
    if(wrong==='orphan')f.copies.shift();
    if(wrong==='onlyCredit')f.copies.splice(0,2);
    f.locks.clear();
    await assert.rejects(f.run());
    assert.equal(f.posts.length,2);
  }
});
test('la réservation sur disque précède le transport et résiste à deux lancements et aux redémarrages',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cp-trial-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const f=fixture();
  const pair=await Promise.all([f.run({claimOnce:trialJournal(dir)}),f.run({claimOnce:trialJournal(dir)})]);
  assert.ok(pair.some(r=>r.state==='verified'));assert.equal(f.posts.length,2);
  const files=await readdir(dir);
  assert.equal(files.length,2);
  for(const path of files)assert.doesNotMatch(await readFile(join(dir,path),'utf8'),/secret|token|<Invoice|<CreditNote/);
  const newProcess=fixture();
  assert.notEqual((await newProcess.run({claimOnce:trialJournal(dir)})).state,'verified');
  assert.equal(newProcess.posts.length,0);
});

test('une facture retardée peut être relue, seule la pièce manquante est ensuite autorisée',async()=>{
  const flags={delay:true}, f=fixture(flags);
  assert.equal((await f.run()).state,'pending');
  assert.equal(f.posts.length,1);
  f.copies.push({...f.copies[0],direction:'in',company_id:8,id:12,external_id:null});
  flags.delay=false;
  assert.equal((await f.run({allowDeposit:false})).kind,'credit');
  assert.equal(f.posts.length,1);
  const resumed=await f.run();
  assert.equal(resumed.state,'verified');
  assert.deepEqual(resumed.submitted,['credit']);
  assert.equal(f.posts.length,2);
});
test('un refus immédiat de l’avoir conserve les deux réservations',async()=>{
  const f=fixture({refuseCredit:true});
  assert.equal((await f.run()).state,'rejected');
  assert.notEqual((await f.run()).state,'verified');
  assert.equal(f.posts.length,2);
});
test('pas de dépôt si la lecture ou la réservation échoue, arrêt sur accusé incohérent',async()=>{
  const f=fixture({broken:true});
  await assert.rejects(f.run());
  assert.equal(f.posts.length,0);
  const g=fixture();
  await assert.rejects(g.run({claimOnce:async()=>{throw Error('disk')}}));
  assert.equal(g.posts.length,0);
  const h=fixture({conflict:true});
  await assert.rejects(h.run(),/RECEIPT_CONFLICT/);
  assert.equal(h.posts.length,1);
});
test('une pièce sans nom de société attendu, mal routée ou hors essai reste bloquée',async()=>{
  for(const [from,to] of [['315143296_8','315143296_9'],['CP-API-261216-1','OTHER'],['>300.00<','>301.00<'],['381','380'],['Simulation Clementplane','TEST']]){
    const f=fixture(),xml=documents.credit.xml.replace(from,to);
    await assert.rejects(f.run({documents:{...documents,credit:{xml,sha256:digest(xml)}}}),/FILES/);
    assert.equal(f.calls.length,0);
  }
});
test('une liste sans détail exige une seconde lecture liée à la bonne société',async()=>{
  const flags={unexpanded:true};
  const f=fixture(flags);
  assert.equal((await f.run()).state,'verified');
  flags.invalidDetail=true;
  f.locks.clear();
  await assert.rejects(f.run(),/INVALID_PAGE/);
  assert.equal(f.posts.length,2);
});

test('un numéro tardif relit le même document sans répéter le dépôt',async()=>{
  for(const flags of [{blanks:{11:2,12:1,21:1,22:1}},{detailOnly:{11:1,22:1}}]){
    const waits=[],f=fixture(flags);
    const result=await f.run({wait:async ms=>waits.push(ms)});
    assert.equal(result.state,'verified');
    assert.deepEqual(waits,flags.blanks?[1000,2000,1000,1000,1000]:[1000,1000]);
    assert.deepEqual(f.posts.map(p=>p.body),[documents.invoice.xml,documents.credit.xml]);
  }
});
test('un numéro durablement absent bloque la suite, y compris au redémarrage',async()=>{
  const f=fixture({blanks:{11:100}});
  for(let i=0;i<2;i++){
    const waits=[];
    await assert.rejects(f.run({wait:async ms=>waits.push(ms)}),/SUPERPDP_MISSING_NUMBER/);
    assert.deepEqual(waits,[1000,2000,4000,8000]);
    assert.equal(f.posts.length,1);
    assert.equal(f.locks.size,1);
  }
});
const creditOnlyFor={out:11,in:12};
test('la reprise exige les deux exemplaires connus, même sans réservation locale',async()=>{
  const f=fixture();
  for(const value of [null,{},false,{out:11,in:11},{out:11,in:'12'},{out:0,in:12}]){
    await assert.rejects(f.run({creditOnlyFor:value}),/CONFIGURATION/);
  }
  assert.equal(f.calls.length,0);
  await assert.rejects(f.run({creditOnlyFor}),/INVOICE_BINDING/);
  assert.equal(f.posts.length,0);
  assert.equal(f.locks.size,0);
  await f.run();
  f.copies.splice(2);f.locks.clear();f.posts.length=0;
  for(const wrong of [{out:10,in:12},{out:11,in:13},{out:12,in:11}]){
    await assert.rejects(f.run({creditOnlyFor:wrong}),/INVOICE_BINDING/);
  }
  assert.equal((await f.run({creditOnlyFor,allowDeposit:false})).kind,'credit');
  assert.equal(f.posts.length,0);
  assert.equal(f.locks.size,0);
  assert.deepEqual((await f.run({creditOnlyFor})).submitted,['credit']);
  assert.deepEqual((await f.run({creditOnlyFor})).submitted,[]);
  assert.deepEqual(f.posts.map(p=>p.body),[documents.credit.xml]);
});
test('la reprise interrompt un changement de société pendant la numérotation',async()=>{
  const flags={blanks:{11:1}},f=fixture(flags);
  await assert.rejects(f.run({wait:async()=>{flags.invalidDetail=true;}}),/INVALID_PAGE/);
  assert.equal(f.posts.length,1);
});

test('un refus ou un rejet tardif bloque aussi l’avoir après relance du contrôle',async()=>{
  for(const signal of ['api:invalid','api:rejected','fr:210','fr:213','fr:501',
                       'ppf:refused','ppf:rejected','ppf:flow-1-rejected']){
    const f=fixture({signal});
    assert.equal((await f.run()).state,'review',signal);
    assert.equal((await f.run({creditOnlyFor})).state,'review',signal);
    assert.deepEqual(f.posts.map(p=>p.body),[documents.invoice.xml]);
    assert.equal(f.locks.size,1);
  }
});
