import assert from 'node:assert/strict';
import test from 'node:test';
import {pilotDocuments} from '../../services/billing/providers/superpdp-pilot.mjs';
import {runPaymentPilot} from '../../services/billing/providers/superpdp-check.mjs';

const seller={companyId:7,clientId:'A',clientSecret:'alpha'};
const buyer={companyId:8,clientId:'B',clientSecret:'beta'};
const documents=pilotDocuments(7,8);

function fixture(flags={}){
  const submissions=[],locks=new Set(),reports=[],records=[],payments=[],calls=[];
  const claimOnce=async ({externalId})=>{
    if(locks.has(externalId))return false;
    locks.add(externalId);
    return true;
  };
  async function request(target,o){
    const url=new URL(target),path=url.pathname.split('/').pop();
    calls.push([url.origin,o.method,o.redirect,path]);
    if(path==='token')return Response.json({access_token:new URLSearchParams(o.body).get('client_id')});
    if(path==='validation_reports'){
      assert.equal(o.headers?.Authorization,undefined);
      const xml=await o.body.get('file').text();
      reports.push(xml);
      return Response.json({data:[{is_valid:flags.valid??(xml===documents.invoice.xml)}]});
    }
    const out=o.headers.Authorization==='Bearer A',company_id=out?7:8,direction=out?'out':'in';
    if(!out)assert.equal(o.headers.Authorization,'Bearer B');
    const company={id:company_id,env:flags.live&&!out?'production':'sandbox',formal_name:out?'Burger Queen':'Tricatel'};
    if(path==='me')return Response.json(company);
    if(path==='directory_entries'){
      const main={company:flags.foreign?{...company,id:9}:company,status:flags.directory??'created',
        identifier:'0225:315143296_'+company_id,directory:'peppol',is_replyto:!!flags.reply};
      if(flags.omit)delete main.is_replyto;
      const reply={...main,identifier:main.identifier+'_replyto',is_replyto:true};
      if(flags.rows)return flags.rows({out,main,reply});
      if(!out&&flags.denied)return new Response('private',{status:403});
      if(!out&&flags.replyOnly)return Response.json({data:[reply]});
      return Response.json({data:[reply,main]});
    }
    if(o.method==='POST'){
      assert.equal(out,true);
      if(path==='invoice_events'){
        payments.push(JSON.parse(o.body));
        if(flags.lost75)throw Error('offline');
        return Response.json({});
      }
      assert.equal(path,'invoices');
      const negative=o.body===documents.negative.xml;
      const item=negative?documents.negative:documents.invoice;
      assert.equal(item.xml,o.body);
      assert.equal(item.externalId,url.searchParams.get('external_id'));
      submissions.push(item.number);
      if(flags.refuse||(negative&&flags.refuseNegative))return new Response(null,{status:400});
      const doc={id:negative?20:10,direction,company_id,external_id:item.externalId,
        en_invoice:{number:item.number,type_code:380,currency_code:'EUR',totals:{total_with_vat:'300.00'}}};
      records.push(doc);
      if(!negative&&!flags.missing)records.push({...doc,id:11,direction:'in',company_id:8,external_id:null});
      if(negative&&flags.negativeDelivered)records.push({...doc,id:21,direction:'in',company_id:8,external_id:null});
      if(flags.lost)throw Error('offline');
      return Response.json(doc);
    }
    if(path==='invoices'){
      const data=records.filter(doc=>doc.direction===direction);
      return Response.json({data,count:data.length,has_before:false,has_after:false});
    }
    const id=Number(path==='invoice_events'?url.searchParams.get('invoice_id'):path);
    const doc=records.find(r=>r.id===id&&r.company_id===company_id);
    assert.ok(doc);
    if(url.searchParams.has('format')){
      const xml=(id===20?documents.negative:documents.invoice).xml;
      if(flags.original)return flags.original(xml,out,id);
      return new Response(xml+(!out&&flags.tamper?' ':''));
    }
    if(path!=='invoice_events')return Response.json(doc);
    const codes=id===20?[...(flags.rejectTrail??[flags.negative??'api:invalid'])]:
      out?['api:uploaded','fr:200','fr:201','fr:203','fr:202']:['fr:202','fr:203'];
    if(out&&flags.extra)codes.push(flags.extra);
    if((id===10||id===11)&&payments.length&&!flags.invisible)codes.push('fr:212');
    const data=codes.map((status_code,i)=>({invoice_id:id,id:i+1,status_code,
      created_at:'2026-12-17T10:00:00Z',details:status_code==='fr:212'?structuredClone(payments[0]?.details):undefined}));
    if(flags.page)return flags.page({id,data,after:Number(url.searchParams.get('starting_after_id'))});
    return Response.json({data,has_after:false});
  }
  const run=(mode,resumeInvoice)=>runPaymentPilot({seller,buyer,request,mode,resumeInvoice,claimOnce,wait:async()=>{}});
  return {run,reports,submissions,payments,locks,calls,records};
}

test('deux entreprises, validation comparative, facture synthétique et 75 € sans double dépôt',async()=>{
  const f=fixture();
  assert.equal(await f.run(),'FACTURE_ABSENTE');
  assert.equal(f.reports.length,0);
  assert.equal(await f.run('CONTROLER'),'OK_CONTROLE');
  assert.deepEqual(f.reports,[documents.invoice.xml,documents.negative.xml]);
  assert.equal(f.locks.size,0);
  assert.equal(await f.run('TESTER'),'OK_75');
  assert.equal(await f.run('TESTER'),'OK_75');
  assert.equal(await f.run(),'OK_75');
  assert.deepEqual(f.submissions,['CP-PILOT-261217-1']);
  assert.deepEqual(f.payments,[{invoice_id:10,status_code:'fr:212',details:[{reported_data:[
    {date:'2026-12-17',amount:'75.00',value_percent:'20.0',currency_code:'EUR',type_code:'MEN'},
  ]}]}]);
  assert.equal(f.locks.size,2);
  assert.ok(f.calls.every(([origin,,redirect])=>origin==='https://api.superpdp.tech'&&redirect==='error'));
});

test('la pièce à un centime d’écart exige un choix distinct après rapprochement et un rejet explicite',async()=>{
  for(const [flags,expected] of [[{},'OK_75_REJET'],[{refuseNegative:true},'REFUS_HTTP_NEGATIF'],
    [{negative:'fr:210'},'VERIFIER_NEGATIF'],[{negative:'api:uploaded'},'ATTENTE_REJET']]){
    const f=fixture(flags);
    assert.equal(await f.run('REJET'),'FACTURE_ABSENTE');
    assert.equal(await f.run('TESTER'),'OK_75');
    assert.equal(await f.run('REJET'),expected);
    await f.run('REJET');
    assert.deepEqual(f.submissions,['CP-PILOT-261217-1','CP-PILOT-261217-2']);
    assert.equal(f.payments.length,1);
  }
});

test('production, annuaire tiers, mauvaise adresse et validation indécise ne déclenchent aucun dépôt',async()=>{
  for(const flags of [{live:true},{directory:'pending'},{directory:'error'},{foreign:true},{reply:true},{valid:true},{valid:false}]){
    const f=fixture(flags);
    if(flags.live)await assert.rejects(f.run('TESTER'),/BUYER_IDENTITY/);
    else assert.match(await f.run('TESTER'),/^(ANNUAIRE_BQ_[A-Z]+_TR_[A-Z]+|ECART_NON_DETECTE|TEMOIN_INVALIDE)$/);
    assert.equal(f.locks.size+f.submissions.length+f.payments.length,0);
  }
});

test('copie modifiée, refus, absence, statut concurrent ou incomplet bloquent les 75 €',async()=>{
  for(const flags of [{tamper:true},{missing:true},{refuse:true},{extra:'fr:213'},{extra:'fr:210'},
    {extra:'fr:212'},{extra:'ppf:payment-received'},{extra:'fr:207'}]){
    const f=fixture(flags);
    if(flags.tamper)await assert.rejects(f.run('TESTER'),/INVOICE_IN_ORIGINAL/);
    else assert.match(await f.run('TESTER'),/^(VERIFIER_FACTURE|ATTENTE_REMISE|REFUS_HTTP|VERIFIER_75)$/);
    assert.equal(f.payments.length,0);
    assert.equal(f.submissions.length,1);
  }
});

test('coupure à chaque écriture et changement du montant dans le retour',async()=>{
  const f=fixture({lost:true,lost75:true});
  assert.equal(await f.run('TESTER'),'DEPOT_INCERTAIN');
  assert.equal(await f.run('TESTER'),'OK_75');
  f.payments[0].details[0].reported_data[0].amount='300.00';
  assert.equal(await f.run('TESTER'),'VERIFIER_75');
  assert.equal(f.payments.length,1);
  assert.equal(f.submissions.length,1);
  const g=fixture({lost75:true,invisible:true});
  assert.equal(await g.run('TESTER'),'ATTENTE_75');
  assert.equal(await g.run('TESTER'),'ATTENTE_75');
  assert.equal(g.payments.length,1);
});

test('Peppol avec is_replyto absent sur la ligne principale et ligne technique en premier',async()=>{
  const f=fixture({omit:true});
  assert.equal(await f.run('TESTER'),'OK_75');
  assert.equal(await f.run('REJET'),'OK_75_REJET');
  assert.equal(await f.run('TESTER'),'OK_75_REJET');
  assert.equal(f.payments.length,1);
  assert.deepEqual(f.submissions,['CP-PILOT-261217-1','CP-PILOT-261217-2']);
  const mixed=fixture({rows:({out,main,reply})=>{
    if(out)delete main.is_replyto;
    return Response.json({data:[main,reply]});
  }});
  assert.equal(await mixed.run('CONTROLER'),'OK_CONTROLE');
  assert.equal(mixed.locks.size,0);
});

test('diagnostic par société, aucun appel de validation ou dépôt en cas de doute',async()=>{
  for(const [code,rows] of [
    ['REPONSE',(_m,r)=>[r]],['REPONSE',m=>[{...m,is_replyto:true}]],
    ['CHAMP',m=>[{...m,is_replyto:null}]],['CHAMP',m=>[{...m,is_replyto:'false'}]],
    ['ABSENTE',m=>[{...m,identifier:m.identifier+'0'}]],
    ['RESEAU',m=>[{...m,directory:'ppf'}]],
    ['DOUBLON',m=>[m,{...m,status:'pending'}]],['DOUBLON',m=>[m,m]],
    ['ENTITE',m=>[m,{...m,company:{...m.company,id:9}}]],
    ['ENV',m=>[{...m,company:{...m.company,env:'production'}}]],
    ['ATTENTE',m=>[{...m,status:'pending'}]],['ERREUR',m=>[{...m,status:'error'}]],
    ['ETAT',m=>[{...m,status:'secret-alpha'}]],['VIDE',()=>[]],
  ]){
    const f=fixture({omit:true,rows:({out,main,reply})=>Response.json({data:out?[main,reply]:rows(main,reply)})});
    assert.equal(await f.run('TESTER'),'ANNUAIRE_BQ_OK_TR_'+code);
    assert.equal(f.reports.length+f.locks.size+f.submissions.length+f.payments.length,0);
    assert.ok(f.calls.every(([,method,,path])=>method==='GET'||path==='token'));
  }
});

test('les erreurs HTTP et les pages incomplètes sont réduites à des codes sans données du client',async()=>{
  for(const [code,read] of [
    ['HTTP403',()=>new Response('private buyer info',{status:403})],
    ['HTTP429',()=>new Response('private token',{status:429})],
    ['FORMAT',()=>Response.json({data:'sensitive'})],['FORMAT',()=>new Response('not json')],
    ['PAGE',m=>Response.json({data:[m],has_after:true})],['LECTURE',()=>{throw Error('private');}],
  ]){
    const f=fixture({rows:({out,main})=>out?read(main):Response.json({data:[main]})});
    assert.equal(await f.run('CONTROLER'),'ANNUAIRE_BQ_'+code+'_TR_OK');
    assert.equal(f.reports.length+f.locks.size+f.submissions.length+f.payments.length,0);
  }
});

const existing={out:10,in:11};
const preamble='<?xml version="1.0" encoding="UTF-8"?>';
function priorDeposit(flags={}){
  const f=fixture(flags);
  const {number,externalId}=documents.invoice;
  const en_invoice={number,type_code:380,currency_code:'EUR',totals:{total_with_vat:'300.00'}};
  f.records.push({id:10,direction:'out',company_id:7,external_id:externalId,en_invoice},
    {id:11,direction:'in',company_id:8,external_id:null,en_invoice});
  return f;
}
const delivered=(xml,out)=>preamble+(out?'\n'+xml:xml.split('>\n<').join('><'));

test('reprise sur deux originaux déjà remis, avec les seuls sauts de ligne de présentation retirés côté achat',async()=>{
  const f=priorDeposit({original:(xml,out)=>new Response(delivered(xml,out))});
  assert.equal(await f.run('LIRE',existing),'ATTENTE_75');
  assert.equal(f.locks.size+f.reports.length+f.payments.length,0);
  assert.equal(await f.run('REPRENDRE',existing),'OK_75');
  assert.equal(await f.run('REPRENDRE',existing),'OK_75');
  assert.equal(f.reports.length,0);
  assert.deepEqual(f.submissions,[]);
  assert.equal(f.payments.length,1);
  assert.equal(f.payments[0].invoice_id,existing.out);
  assert.equal(await f.run('REJET',existing),'OK_75_REJET');
  assert.deepEqual(f.submissions,[documents.negative.number]);
  assert.equal(f.payments.length,1);
});

test('la reprise refuse une modification de texte, de montant, de routage, un fichier tronqué ou un vendeur compacté',async()=>{
  for(const change of [
    s=>s.replace('300.00','300.01'),s=>s.replace('315143296_8','315143296_9'),
    s=>s.replace('\n#PMD#','#PMD#'),s=>s.replace('de formation','de  formation'),
    s=>s.replace('><cbc:ID>', '> <cbc:ID>'),s=>s.slice(0,-1),s=>s+' ',s=>s.replace(preamble,''),
  ]){
    const f=priorDeposit({original:(xml,out)=>new Response(out?delivered(xml,true):change(delivered(xml,false)))});
    await assert.rejects(f.run('REPRENDRE',existing),/INVOICE_IN_ORIGINAL/);
    assert.equal(f.locks.size+f.submissions.length+f.payments.length,0);
  }
  const compactSeller=priorDeposit({original:xml=>new Response(delivered(xml,false))});
  await assert.rejects(compactSeller.run('REPRENDRE',existing),/INVOICE_OUT_ORIGINAL/);
  assert.equal(compactSeller.locks.size,0);
  const partial=priorDeposit({original:(xml,out)=>new Response(delivered(xml,out),{status:out?200:206})});
  await assert.rejects(partial.run('REPRENDRE',existing),/INVOICE_IN_ORIGINAL/);
  assert.equal(partial.locks.size,0);
});

test('identités de reprise obligatoires, aucun dépôt possible si la facture manque ou change',async()=>{
  for(const pair of [undefined,{},null,{out:10,in:10},{out:'10',in:11},{out:0,in:11}]){
    const f=fixture();
    await assert.rejects(f.run('REPRENDRE',pair),/CONFIGURATION/);
    assert.equal(f.calls.length,0);
  }
  for(const mode of ['REPRENDRE','REJET','LIRE']){
    for(const f of [fixture(),priorDeposit()]){
      await assert.rejects(f.run(mode,{out:10,in:12}),/INVOICE_BINDING/);
      assert.equal(f.locks.size+f.submissions.length+f.payments.length+f.reports.length,0);
    }
  }
  const f=fixture();
  await assert.rejects(f.run('TESTER',existing),/CONFIGURATION/);
  assert.equal(f.calls.length,0);
});

test('après coupure pendant les 75 €, reprise par consultation uniquement, sans facture ni second paiement',async()=>{
  const f=priorDeposit({lost75:true,invisible:true});
  assert.equal(await f.run('REPRENDRE',existing),'ATTENTE_75');
  assert.equal(await f.run('REPRENDRE',existing),'ATTENTE_75');
  assert.equal(await f.run('REJET',existing),'ATTENTE_75');
  assert.equal(f.payments.length,1);
  assert.equal(f.submissions.length,0);
  assert.equal(f.reports.length,0);
});

// A rejected file can be listed without a display number. Keep the two
// receipts for 75 EUR on separate sides of the same invoice.
function completedPilot(flags={}){
  const f=priorDeposit({omit:true,rejectTrail:['api:uploaded','fr:213'],
    original:(xml,out)=>new Response(delivered(xml,out)),...flags});
  f.payments.push({invoice_id:10,status_code:'fr:212',details:[{reported_data:[
    {date:'2026-12-17',amount:'75.00',value_percent:'20.0',currency_code:'EUR',type_code:'MEN'},
  ]}]});
  f.records.push({id:20,company_id:7,direction:'out',external_id:documents.negative.externalId,en_invoice:null});
  return f;
}

test('relecture du rejet 213 sans numéro affiché, après un unique 212 visible des deux côtés',async()=>{
  for(const mode of ['LIRE','REPRENDRE','REJET']){
    const f=completedPilot();
    assert.equal(await f.run(mode,existing),'OK_75_REJET');
    assert.equal(f.payments.length,1);
    assert.equal(f.locks.size+f.reports.length+f.submissions.length,0);
    assert.ok(f.calls.every(([,method,,path])=>method==='GET'||path==='token'));
    assert.equal(f.records.at(-1).en_invoice,null);
  }
});

test('la référence seule ou un autre historique ne libère jamais un dépôt sans numéro',async()=>{
  const changed=completedPilot({original:(xml,out,id)=>new Response(delivered(
    id===20?xml.replace('300.01','300.02'):xml,out))});
  const wrong=completedPilot();
  wrong.records.at(-1).external_id=documents.invoice.externalId;
  const duplicate=completedPilot();
  duplicate.records.push({...duplicate.records.at(-1),id:21});
  const reverse=completedPilot();
  Object.assign(reverse.records.at(-1),{company_id:8,direction:'in'});
  for(const f of [changed,wrong,duplicate,reverse,...[
    ['api:uploaded'],['fr:210'],['fr:213','fr:203'],['fr:212','fr:213'],['api:invalid'],
  ].map(rejectTrail=>completedPilot({rejectTrail}))]){
    await assert.rejects(f.run('REJET',existing),/MISSING_NUMBER|DUPLICATE_REFERENCE|REJECTION_PROOF/);
    assert.equal(f.payments.length,1);
    assert.equal(f.locks.size+f.reports.length+f.submissions.length,0);
  }
});

test('un paiement ou signal fiscal visible sur un seul exemplaire interdit toute nouvelle déclaration',async()=>{
  for(const [side,signal] of [[11,'fr:212'],[11,'ppf:payment-received'],[11,'ppf:payment-received-ack'],[10,'fr:212']]){
    let injected=false;
    const f=priorDeposit({page:({id,data,after})=>{
      if(id===side&&!injected){
        if(!after)return Response.json({data,has_after:true});
        injected=true;
        return Response.json({data:[{...data.at(-1),id:after+1,status_code:signal}],has_after:false});
      }
      return Response.json({data,has_after:false});
    }});
    assert.equal(await f.run('REPRENDRE',existing),'VERIFIER_75');
    assert.ok(injected);
    assert.equal(f.locks.size+f.reports.length+f.submissions.length+f.payments.length,0);
  }
});

test('le pilote compare le paiement chez l’acheteur, même après un redémarrage',async()=>{
  for(const change of [
    data=>{data.at(-1).details[0].reported_data[0].amount='75.01';},
    data=>{data.at(-1).details[0].reported_data[0].date='2026-12-18';},
    data=>{data.at(-1).details=undefined;},
    data=>{data.push({...data.at(-1),id:data.at(-1).id+1});},
    data=>{data.pop();},
  ]){
    const f=priorDeposit({page:({id,data})=>{
      if(id===11&&data.at(-1).status_code==='fr:212')change(data);
      return Response.json({data,has_after:false});
    }});
    assert.equal(await f.run('REPRENDRE',existing),'VERIFIER_75');
    for(const mode of ['LIRE','REPRENDRE','REJET'])assert.equal(await f.run(mode,existing),'VERIFIER_75');
    assert.equal(f.payments.length,1);
    assert.equal(f.locks.size,1);
    assert.equal(f.submissions.length+f.reports.length,0);
  }
});

test('la copie acheteur peut être en retard sans provoquer un deuxième paiement',async()=>{
  let delayed=0;
  const f=priorDeposit({lost75:true,page:({id,data})=>{
    if(id===11&&data.at(-1).status_code==='fr:212'&&delayed++===0)data.pop();
    return Response.json({data,has_after:false});
  }});
  assert.equal(await f.run('REPRENDRE',existing),'OK_75');
  assert.ok(delayed>=2);
  assert.equal(f.payments.length,1);
  assert.equal(f.locks.size,1);
});

test('le rejet du témoin erroné exclut toute remise, tout paiement et toute copie acheteur tardive',async()=>{
  for(const flags of [{negativeDelivered:true},...['fr:202','fr:212','fr:205','ppf:payment-received'].map(code=>({
    rejectTrail:['api:uploaded',code,'fr:213'],
  }))]){
    const f=priorDeposit(flags);
    assert.equal(await f.run('REPRENDRE',existing),'OK_75');
    assert.equal(await f.run('REJET',existing),'VERIFIER_NEGATIF');
    assert.equal(await f.run('LIRE',existing),'VERIFIER_NEGATIF');
    assert.equal(f.payments.length,1);
    assert.deepEqual(f.submissions,[documents.negative.number]);
  }
});

test('les signaux fiscaux ne confirment ni ne dupliquent le versement témoin',async()=>{
  for(const extra of [null,'ppf:payment-received','ppf:payment-received-ack']){
    const f=priorDeposit({page:({id,data})=>{
      if(id===11&&data.at(-1).status_code==='fr:212'){
        for(const code of ['ppf:payment-received','ppf:payment-received-ack',extra].filter(Boolean))
          data.push({...data[0],id:data.at(-1).id+1,status_code:code});
      }
      return Response.json({data,has_after:false});
    }});
    for(const mode of ['REPRENDRE','LIRE','REPRENDRE'])
      assert.equal(await f.run(mode,existing),extra?'VERIFIER_75':'OK_75');
    assert.equal(f.payments.length,1);
    assert.equal(f.submissions.length,0);
  }
});

test('deux encaissements déjà déclarés et une éventuelle correction ne relancent jamais le versement témoin',async()=>{
  for(const unknownCorrection of [false,true]){
    const f=priorDeposit({page:({data})=>{
      const first=data.at(-1);
      const second=structuredClone(first);
      second.id++;
      second.details[0].reported_data[0].amount='45.00';
      data.push(second);
      // The correction format is unresolved. A further receipt with no
      // usable detail must not be interpreted as permission to resend.
      if(unknownCorrection)data.push({...first,id:second.id+1,details:undefined});
      return Response.json({data,has_after:false});
    }});
    f.payments.push({invoice_id:10,status_code:'fr:212',details:[{reported_data:[
      {date:'2026-12-17',amount:'75.00',value_percent:'20.0',currency_code:'EUR',type_code:'MEN'},
    ]}]});
    for(const mode of ['LIRE','REPRENDRE','REJET','REPRENDRE']){
      assert.equal(await f.run(mode,existing),'VERIFIER_75');
    }
    assert.equal(f.payments.length,1);
    assert.equal(f.locks.size+f.reports.length+f.submissions.length,0);
    assert.ok(f.calls.every(([,method,,path])=>method==='GET'||path==='token'));
  }
});
