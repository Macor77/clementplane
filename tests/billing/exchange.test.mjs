import assert from 'node:assert/strict';
import test from 'node:test';
import {checkSandboxExchange} from '../../services/billing/providers/superpdp-exchange.mjs';
import {openSandboxReaders} from '../../services/billing/providers/superpdp-check.mjs';
import {originalProof} from '../../services/billing/providers/superpdp-original.mjs';

const seller={companyId:7,clientId:'supplier',clientSecret:'simulated-out'};
const buyer={companyId:8,clientId:'customer',clientSecret:'simulated-in'};
const xml=kind=>'<'+kind+' xmlns="urn:oasis:names:specification:ubl:schema:xsd:'+kind+'-2" xmlns:cbc="urn:cbc"><cbc:Note>Simulation Clementplane</cbc:Note></'+kind+'>';
const pair={
  invoice:{out:17,in:18,number:'TEST-F1',proof:originalProof(xml('Invoice'))},
  credit:{out:19,in:20,number:'TEST-A1',proof:originalProof(xml('CreditNote'))},
  totalWithVat:'300.00',
};
function fixture(change={}) {
  const calls=[];
  const request=async (target,options)=>{
    const url=new URL(target),path=url.pathname;
    calls.push([options.method,path,options.redirect,options.cache,url.origin]);
    if (path==='/oauth2/token'){
      const id=new URLSearchParams(options.body).get('client_id');
      return Response.json({access_token:'opaque-'+id});
    }
    const outgoing=options.headers.Authorization==='Bearer opaque-supplier';
    if(!outgoing && options.headers.Authorization!=='Bearer opaque-customer')throw Error('wrong token');
    const company_id=outgoing?7:8;
    if(path==='/v1.beta/companies/me'){
      return Response.json({id:company_id,env:change.liveBuyer&&!outgoing?'production':'sandbox'});
    }
    if(change.exception)throw Error('opaque-customer secret');
    if(path==='/v1.beta/invoice_events'){
      const invoice_id=Number(url.searchParams.get('invoice_id'));
      const codes=outgoing?['api:uploaded','fr:200','fr:201','fr:202','fr:203']:['fr:202','fr:203'];
      if(change.pending&&!outgoing)codes.pop();
      if(change.reject)codes.push('fr:213');
      if(change.signal && outgoing && invoice_id===17)codes.push(change.signal);
      const after=Number(url.searchParams.get('starting_after_id'));
      const data=codes.map((status_code,i)=>({invoice_id,id:i+1,status_code,created_at:'2026-12-15T08:50:00Z'}));
      if(change.foreign)data[0].invoice_id+=2;
      if(change.repeat && after) return Response.json({data:[data[0]],has_after:true});
      return Response.json({data:after?data.slice(after):data.slice(0,1),has_after:!after&&data.length>1});
    }
    const id=Number(path.split('/').pop()), credit=id>=19;
    assert.equal(outgoing,id%2===1);
    if(url.searchParams.get('format')==='original'){
      const bytes=xml(credit?'CreditNote':'Invoice');
      return new Response('<?xml version="1.0" encoding="UTF-8"?>'+(outgoing?'\n':'')+bytes+
        (change.edited&&!outgoing?' ':''));
    }
    return Response.json({company_id,direction:outgoing?'out':'in',id,
      en_invoice:{number:credit?'TEST-A1':'TEST-F1',type_code:credit?381:380,currency_code:'EUR',
        totals:{total_with_vat:'300.0000'},
        preceding_invoice_references:credit?[{reference:change.link?'other':'TEST-F1'}]:[],
        ...change.fields},...change.doc});
  };
  return {calls,run:(manifest=pair)=>checkSandboxExchange({seller,buyer,request,manifest})};
}

test('quatre originaux et quatre historiques paginés, seuls les deux jetons utilisent POST',async()=>{
  const {run,calls}=fixture();
  const result=await run();
  assert.equal(result.state,'verified');
  assert.deepEqual(result.forms,['xml-lf','xml','xml-lf','xml']);
  assert.deepEqual(calls.filter(([m])=>m!=='GET').map(([,p])=>p),['/oauth2/token','/oauth2/token']);
  assert.ok(calls.every(([,p,r,c,origin])=>r==='error'&&c==='no-store'&&origin==='https://api.superpdp.tech'&&
    /^\/(?:oauth2\/token|v1\.beta\/(?:companies\/me|invoices\/\d+|invoice_events))$/.test(p)));
  assert.equal(calls.filter(([,p])=>p.endsWith('invoice_events')).length,8);
  assert.doesNotMatch(JSON.stringify(result),/TEST-|opaque|simulated|Clementplane/);
});

test('aucune pièce lue avant confirmation des deux sociétés et contrôle des références',async()=>{
  const live=fixture({liveBuyer:true});
  await assert.rejects(live.run(),/BUYER_IDENTITY/);
  assert.equal(live.calls.length,4);
  for(const copy of [{out:0},{in:pair.invoice.in},{number:pair.invoice.number},{proof:[]}]){
    const f=fixture();
    await assert.rejects(f.run({...pair,credit:{...pair.credit,...copy}}),/CONFIGURATION/);
    assert.equal(f.calls.length,0);
  }
});

test('une divergence de pièce, de lien, de devise ou de montant ne produit jamais de succès',async()=>{
  for (const change of [{doc:{company_id:22}},{doc:{direction:'in'}},{doc:{id:99}},{link:true},{edited:true},
    {fields:{type_code:384}},{fields:{number:'unknown'}},{fields:{currency_code:'USD'}},
    {fields:{totals:{total_with_vat:'300.001'}}},{exception:true},{foreign:true},{repeat:true}]) {
    const f=fixture(change);
    await assert.rejects(f.run(),error=>/^SUPERPDP_(INVOICE|CREDIT)_(OUT|IN)_(DOCUMENT|ORIGINAL|EVENTS)$/.test(error.message));
  }
});
test('un événement absent ou un rejet est distinct d’un échange complet',async()=>{
  assert.equal((await fixture({pending:true}).run()).state,'pending');
  assert.equal((await fixture({reject:true}).run()).state,'review');
});

test('un signal fiscal isolé de refus ou de rejet suspend la validation des copies',async()=>{
  for(const signal of ['ppf:refused','ppf:rejected','ppf:payment-received-rejected','ppf:flow-1-rejected']){
    const f=fixture({signal});
    assert.equal((await f.run()).state,'review',signal);
    assert.ok(f.calls.every(([verb,path])=>verb==='GET'||path==='/oauth2/token'));
  }
  for(const signal of ['ppf:validated','ppf:flow-1-ack','ppf:flow-1-response-ok','ppf:payment-received']){
    assert.equal((await fixture({signal}).run()).state,'verified',signal);
  }
});

test('les lecteurs demandent deux sociétés attendues et refusent les chemins hors lecture', async()=>{
  const send=fixture();
  const request=async(url,params)=>{
    send.calls.push(new URL(url).pathname);
    if(url.endsWith('/oauth2/token'))return Response.json({access_token:new URLSearchParams(params.body).get('client_id')});
    return Response.json({env:'sandbox',id:params.headers.Authorization==='Bearer supplier'?7:8});
  };
  await assert.rejects(openSandboxReaders({seller:{...seller,companyId:undefined},buyer,request}),/CONFIGURATION/);
  assert.equal(send.calls.length,0);
  const pair=await openSandboxReaders({seller,buyer,request});
  for(const path of ['invoices','invoices/42/../43','invoices/1?format=ubl','invoice_events','companies/me',
                     'https://other.invalid','invoices/0','../users','invoices/1?format=original&download=true']){
    await assert.rejects(pair.out.get(path),/READ_SCOPE/);
  }
  assert.equal(send.calls.length,4);
  assert.equal(JSON.stringify(pair),'{"out":{"id":7},"in":{"id":8}}');
});
