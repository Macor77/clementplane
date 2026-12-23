/** Two fixed, fictitious pieces only. No configuration, HTTP service, scheduler
 * or default transport. The local operator supplies the sealed test files. */
import {mkdir,open} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {connectTrial} from './superpdp-check.mjs';
import {originalProof} from './superpdp-original.mjs';
import {inspectSandboxCopy} from './superpdp-exchange.mjs';

const refs={
  invoice:{number:'CP-API-261216-1',externalId:'38839582-c553-43d7-b16c-f48459023865'},
  credit:{number:'CP-API-261216-2',externalId:'d35a3bca-c3c5-4320-8143-745f36c9eac5'},
};
const kinds=['invoice','credit'];

// The file is the reservation, even when a crash prevents writing its contents.
// Never remove or reopen one for writing: an absent response is not a refusal.
export function trialJournal(directory) {
  return async ({externalId,companyId,hash})=>{
    if(!Object.values(refs).some(r=>r.externalId===externalId) || !Number.isSafeInteger(companyId) ||
       companyId<=0 || !/^[0-9a-f]{64}$/.test(hash))throw Error('SUPERPDP_JOURNAL');
    let file;
    try{
      await mkdir(directory,{recursive:true,mode:0o700});
      try{
        file=await open(join(directory,companyId+'-'+externalId+'.json'),'wx',0o600);
      }catch(e){
        if(e.code==='EEXIST')return false;
        throw e;
      }
      await file.writeFile(JSON.stringify({externalId,companyId,hash,attemptedAt:new Date().toISOString()}));
      await file.sync();
      return true;
    }catch{throw Error('SUPERPDP_JOURNAL');}
    finally{if(file)await file.close();}
  };
}

function prepare(documents,seller,buyer) {
  const result={};
  for(const kind of kinds){
    const {xml,sha256}=documents?.[kind]??{};
    const bad=()=>{throw Error('SUPERPDP_TRIAL_FILES');};
    if(typeof xml!=='string'||xml.length>50000)bad();
    const proof=originalProof(xml);
    const primaryId=xml.match(/<cbc:ID>([^<]+)<\/cbc:ID>/)?.[1];
    const routes=[...xml.matchAll(/<cbc:EndpointID schemeID="0225">([^<]+)<\/cbc:EndpointID>/g)].map(m=>m[1]);
    const credit=kind==='credit';
    if(proof.length!==3 || proof[0].sha256!==sha256 || !xml.includes('Simulation Clementplane') ||
       !xml.startsWith(credit?'<CreditNote ':'<Invoice ') || primaryId!==refs[kind].number ||
       !xml.includes(credit?'<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>':'<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>') ||
       !xml.includes('<cbc:IssueDate>2026-12-16</cbc:IssueDate>') ||
       !xml.includes('<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>') ||
       !xml.includes('<cbc:TaxInclusiveAmount currencyID="EUR">300.00</cbc:TaxInclusiveAmount>') ||
       (credit&&!xml.includes('<cac:InvoiceDocumentReference><cbc:ID>'+refs.invoice.number+'</cbc:ID>')) ||
       routes.length!==2 || routes[0]!=='315143296_'+seller || routes[1]!=='315143296_'+buyer)bad();
    result[kind]={...refs[kind],xml,proof,expectedHash:sha256};
  }
  return result;
}

async function locate(session,records) {
  const ids=await session.locate(records);
  if((ids.out.credit&&!ids.out.invoice) || (ids.in.credit&&!ids.in.invoice) ||
     kinds.some(k=>ids.in[k]&&!ids.out[k]))throw Error('SUPERPDP_INCONSISTENT_PAIR');
  const all=[...Object.values(ids.out),...Object.values(ids.in)];
  if(new Set(all).size!==all.length)throw Error('SUPERPDP_INCONSISTENT_PAIR');
  const manifest={totalWithVat:'300.00'};
  for(const kind of kinds)manifest[kind]={...records[kind],out:ids.out[kind],in:ids.in[kind]};
  return manifest;
}

async function verify(session,manifest,kind,readNumbered) {
  const forms=[];
  for(const side of ['out','in']){
    if(!manifest[kind][side])return {state:'pending'};
    const check=await inspectSandboxCopy(session[side],manifest,kind,side,readNumbered);
    if(check.state!=='verified')return {state:check.state};
    forms.push(check.form);
  }
  return {state:'verified',forms};
}

// New submissions require an explicit choice and a durable claim. Even after an
// HTTP timeout the only operation allowed on the same piece is reconciliation.
export async function runSandboxTrial({seller,buyer,documents,request,claimOnce,
    allowDeposit=false,creditOnlyFor,wait=delay,progress=()=>{}}) {
  const pinned=creditOnlyFor===undefined?null:{out:creditOnlyFor?.out,in:creditOnlyFor?.in};
  if(pinned && (pinned.out===pinned.in || ![pinned.out,pinned.in].every(id=>Number.isSafeInteger(id)&&id>0)))
    throw Error('SUPERPDP_CONFIGURATION');
  if(typeof allowDeposit!=='boolean'||(allowDeposit&&typeof claimOnce!=='function')||
     !seller?.companyId || !buyer?.companyId || seller.companyId===buyer.companyId)throw Error('SUPERPDP_CONFIGURATION');
  const records=prepare(documents,seller.companyId,buyer.companyId);
  // The list can expose a receipt before the parsed invoice is available.
  // Retry only the identity-checked GET for that same id, never a submission.
  let retriesLeft=8;
  async function readNumbered(read){
    for(const seconds of [1,2,4,8,0]){
      const doc=await read();
      const number=doc.en_invoice?.number;
      if(typeof number==='string' && number.trim())return doc;
      if(!seconds || !retriesLeft || (number!=null && typeof number!=='string'))
        throw Error('SUPERPDP_MISSING_NUMBER');
      retriesLeft--;
      progress('WAIT_NUMBER');
      await wait(seconds*1000);
    }
  }
  const session=await connectTrial({seller,buyer,request,readNumbered});
  const forms=[],submitted=[];
  const observed=new Map();
  async function snapshot(){
    const manifest=await locate(session,records);
    if(pinned && (manifest.invoice.out!==pinned.out || manifest.invoice.in!==pinned.in))
      throw Error('SUPERPDP_INVOICE_BINDING');
    for(const kind of kinds)for(const side of ['out','in']){
      const key=kind+'-'+side, id=manifest[kind][side];
      if(observed.has(key)&&observed.get(key)!==id)throw Error('SUPERPDP_RECEIPT_CONFLICT');
      if(id)observed.set(key,id);
    }
    return manifest;
  }
  let manifest=await snapshot();
  for(const kind of kinds){
    const label=kind==='invoice'?'FACTURE':'AVOIR';
    progress('CHECK_'+label);
    // The invoice was checked immediately before this point. If the credit
    // is missing, refresh the two lists before claiming its only attempt.
    if(kind==='credit' && allowDeposit && !manifest.credit.out)manifest=await snapshot();
    const record=records[kind];
    let expectedId=manifest[kind].out;
    if(!expectedId){
      if(pinned && kind!=='credit')throw Error('SUPERPDP_INVOICE_BINDING');
      if(!allowDeposit)return {state:'pending',kind,submitted};
      const reply=await session.submit({...record,requireReference:true,claimOnce:async binding=>{
        const reserved=await claimOnce(binding);
        if(reserved===true){submitted.push(kind);progress('SEND_'+label);}
        return reserved===true;
      }});
      if(reply.state==='rejected')return {state:'rejected',kind,submitted};
      expectedId=reply.providerDocumentId;
      manifest=await snapshot();
    }
    progress('READ_'+label);
    for(const seconds of [1,2,3,5,8,12,15,0]){
      const found=manifest[kind].out;
      if(found&&expectedId&&found!==expectedId)throw Error('SUPERPDP_RECEIPT_CONFLICT');
      expectedId??=found;
      const check=await verify(session,manifest,kind,readNumbered);
      if(check.state==='verified'){
        if(kind==='credit' && submitted.includes('credit')){
          const original=await verify(session,manifest,'invoice',readNumbered);
          if(original.state!=='verified')return {state:'review',kind:'invoice',submitted};
        }
        forms.push(...check.forms);
        progress('OK_'+label);
        break;
      }
      if(check.state==='review'||!seconds||!allowDeposit)return {state:check.state,kind,submitted};
      await wait(seconds*1000);
      manifest=await snapshot();
    }
  }
  return {state:'verified',forms,submitted};
}
