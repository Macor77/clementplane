/** Synthetic sandbox rehearsal. No file input, customer data or live transport. */
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {matchOriginal,originalProof} from './superpdp-original.mjs';
import {inspectSandboxCopy} from './superpdp-exchange.mjs';
import {receiptCount} from './superpdp-events.mjs';
import {paymentDigest} from './superpdp-sandbox.mjs';

const day='2026-12-17';
const invoiceKey='ae2a2a3f-7c9f-45d0-bec1-d3595d38d170';
const paymentKey='bf96405a-9404-49e3-87be-7a0537669cb2';
const negativeKey='4dda2e47-2476-4d4b-b3b6-ae6951c5fa35';
const digest=value=>createHash('sha256').update(value).digest('hex');
const validId=n=>Number.isSafeInteger(n)&&n>0;
const route=id=>'315143296_'+id;

function party(role,company,name,siren,vat){
  return `<cac:Accounting${role}Party><cac:Party>
<cbc:EndpointID schemeID="0225">${route(company)}</cbc:EndpointID>
<cac:PostalAddress><cbc:StreetName>1 rue de la Simulation</cbc:StreetName><cbc:CityName>Paris</cbc:CityName><cbc:PostalZone>75001</cbc:PostalZone><cac:Country><cbc:IdentificationCode>FR</cbc:IdentificationCode></cac:Country></cac:PostalAddress>
<cac:PartyTaxScheme><cbc:CompanyID>${vat}</cbc:CompanyID><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>
<cac:PartyLegalEntity><cbc:RegistrationName>${name}</cbc:RegistrationName><cbc:CompanyID schemeID="0002">${siren}</cbc:CompanyID></cac:PartyLegalEntity>
</cac:Party></cac:Accounting${role}Party>`;
}

export function pilotDocuments(seller,buyer){
  if(!validId(seller)||!validId(buyer)||seller===buyer)throw Error('SUPERPDP_CONFIGURATION');
  const tax='<cbc:ID>S</cbc:ID><cbc:Percent>20</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>';
  function build(negative){
    const number=negative?'CP-PILOT-261217-2':'CP-PILOT-261217-1';
    const xml=`<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
<cbc:CustomizationID>urn:cen.eu:en16931:2017</cbc:CustomizationID><cbc:ProfileID>S1</cbc:ProfileID>
<cbc:ID>${number}</cbc:ID><cbc:IssueDate>${day}</cbc:IssueDate><cbc:DueDate>2027-01-16</cbc:DueDate><cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
<cbc:Note>#PMT#Indemnité forfaitaire de recouvrement de 40 euros.
#PMD#Pénalités de retard de 10 pour cent par an.
#AAB#Aucun escompte pour paiement anticipé.
#AAI#Simulation Clementplane sans valeur commerciale. Aucun paiement attendu.</cbc:Note>
<cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
${party('Supplier',seller,'Burger Queen','000000002','FR18000000002')}
${party('Customer',buyer,'Tricatel','000000001','FR15000000001')}
<cac:Delivery><cbc:ActualDeliveryDate>${day}</cbc:ActualDeliveryDate></cac:Delivery>
<cac:PaymentTerms><cbc:Note>Simulation à 30 jours</cbc:Note></cac:PaymentTerms>
<cac:TaxTotal><cbc:TaxAmount currencyID="EUR">50.00</cbc:TaxAmount><cac:TaxSubtotal>
<cbc:TaxableAmount currencyID="EUR">250.00</cbc:TaxableAmount><cbc:TaxAmount currencyID="EUR">50.00</cbc:TaxAmount>
<cac:TaxCategory>${tax}</cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="EUR">250.00</cbc:LineExtensionAmount>
<cbc:TaxExclusiveAmount currencyID="EUR">250.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">300.00</cbc:TaxInclusiveAmount>
<cbc:PayableAmount currencyID="EUR">${negative?'300.01':'300.00'}</cbc:PayableAmount></cac:LegalMonetaryTotal>
<cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="C62">1</cbc:InvoicedQuantity>
<cbc:LineExtensionAmount currencyID="EUR">250.00</cbc:LineExtensionAmount>
<cac:Item><cbc:Name>Atelier fictif de formation</cbc:Name><cac:ClassifiedTaxCategory>${tax}</cac:ClassifiedTaxCategory></cac:Item>
<cac:Price><cbc:PriceAmount currencyID="EUR">250.00</cbc:PriceAmount></cac:Price></cac:InvoiceLine></Invoice>`;
    return {number,xml,externalId:negative?negativeKey:invoiceKey,proof:originalProof(xml),expectedHash:digest(xml)};
  }
  return {invoice:build(false),negative:build(true)};
}

// SUPER PDP marks is_replyto as optional. An absent flag is acceptable
// only on the exact, fixed Peppol address. Never choose the first entry
// or remove a suffix to turn a technical reply address into a recipient.
async function directoryState(side){
  let result;
  try{result=await side.get('directory_entries');}
  catch(error){
    const status=error?.status;
    if(status===200)return 'FORMAT';
    return Number.isInteger(status)&&status>=100&&status<=599?'HTTP'+status:'LECTURE';
  }
  const entries=result?.data;
  if(!Array.isArray(entries))return 'FORMAT';
  if(result.has_after===true||result.has_before===true||
      (result.count!=null&&result.count!==entries.length))return 'PAGE';
  if(entries.length===0)return 'VIDE';
  if(entries.some(e=>e?.company?.id!==side.id))return 'ENTITE';
  if(entries.some(e=>e.company.env!=='sandbox'))return 'ENV';
  const address='0225:'+route(side.id);
  const primary=entries.filter(e=>e.identifier===address);
  if(!primary.length)return entries.some(e=>e.identifier===address+'_replyto')?'REPONSE':'ABSENTE';
  if(primary.length!==1)return 'DOUBLON';
  const entry=primary[0];
  if(entry.directory!=='peppol')return 'RESEAU';
  if(entry.is_replyto===true)return 'REPONSE';
  if(Object.hasOwn(entry,'is_replyto')&&entry.is_replyto!==false)return 'CHAMP';
  if(entry.status==='pending')return 'ATTENTE';
  if(entry.status==='error')return 'ERREUR';
  return entry.status==='created'?'OK':'ETAT';
}

// The buyer's original for this fixed pilot contains the UTF-8 declaration
// and no line feeds BETWEEN tags. Derive one more digest from our template.
// The downloaded bytes, amounts, names and line feeds inside notes are never
// transformed. Keep the sender, other documents and shared verifier strict.
function buyerInvoice(record){
  const compact=record.xml.replaceAll('>\n<','><');
  const expected=originalProof(compact).find(item=>item.form==='xml');
  if(!expected)throw Error('SUPERPDP_TRIAL_FILES');
  return {...record,proof:[...record.proof,{...expected,form:'pilot-in-compact'}]};
}

async function validatePair(documents,request){
  for(const key of ['invoice','negative']){
    const record=documents[key],form=new FormData();
    form.append('file',new Blob([record.xml],{type:'application/xml'}),record.number+'.xml');
    const reply=await request('https://api.superpdp.tech/v1.beta/validation_reports',{
      method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),body:form,
    });
    if(reply.status!==200)return 'VALIDATION_INDISPONIBLE';
    const {data}=await reply.json();
    if(!Array.isArray(data)||data.length!==1||typeof data[0]?.is_valid!=='boolean')return 'RAPPORT_INCOMPLET';
    if(key==='invoice'&&!data[0].is_valid)return 'TEMOIN_INVALIDE';
    if(key==='negative'&&data[0].is_valid)return 'ECART_NON_DETECTE';
  }
  return 'CONTROLE_OK';
}

async function events(session,record){
  const result=[];
  let afterId=0;
  for(let i=0;i<10;i++){
    const page=await session.readEvents({providerDocumentId:record.out,externalId:record.externalId,afterId});
    if(i>0&&!page.events.length)throw Error('SUPERPDP_INVALID_PAGE');
    result.push(...page.events);
    if(page.nextCursor===null)return result;
    afterId=page.nextCursor;
  }
  throw Error('SUPERPDP_INVALID_PAGE');
}

// The seller's rejected test file may have no parsed invoice. The number
// is already in its immutable XML. Recover it only for the exact failed
// pilot, never for a normal invoice, another seller or an incoming copy.
export async function verifiedRejectedNumber(session,doc){
  if(doc.direction!=='out'||doc.company_id!==session.out.id||doc.external_id!==negativeKey||
     !validId(doc.id))return null;
  const {negative}=pilotDocuments(session.out.id,session.in.id);
  const trail=await events(session,{...negative,out:doc.id});
  if(!trail.some(e=>e.code==='fr:213'))return null;
  if(trail.some(e=>!['api:uploaded','fr:213'].includes(e.code)))
    throw Error('SUPERPDP_REJECTION_PROOF');
  const response=await session.out.get('invoices/'+doc.id+'?format=original');
  if(!await matchOriginal(response,negative.proof))throw Error('SUPERPDP_REJECTION_PROOF');
  return negative.number;
}

const isRejection=code=>['api:invalid','api:rejected','fr:213','fr:501'].includes(code);
const paymentResult=history=>{
  const codes=history.map(e=>e.code);
  if(codes.some(isRejection)||codes.some(c=>['fr:206','fr:207','fr:208','fr:210','ppf:refused','ppf:rejected'].includes(c)||
      /^ppf:.*-rejected$/.test(c)))return 'VERIFIER_FACTURE';
  if(receiptCount(codes)===null)return 'VERIFIER_75';
  const received=history.filter(e=>e.code==='fr:212');
  if(received.length)return received.length===1&&received[0].paymentDigest===digest('fr:212|EUR|MEN|'+day+'|2000:7500')
    ?'OK_75':'VERIFIER_75';
  if(codes.some(c=>c.startsWith('ppf:payment-received')))return 'VERIFIER_75';
  return 'ATTENTE_75';
};

// The caller authenticates and binds the two sandbox readers before entry.
// Only TESTER may submit the control invoice. REJET is a separate opt-in
// after a confirmed payment. A read never attempts either write.
export async function executePilot({session,request,mode,resumeInvoice,claimOnce,postPayment,progress,wait=delay}){
  if(mode==='REPRENDRE'&&!resumeInvoice)throw Error('SUPERPDP_CONFIGURATION');
  const seller=session.out.id,buyer=session.in.id;
  const docs=pilotDocuments(seller,buyer);
  const [outgoing,incoming]=await Promise.all([session.out,session.in].map(directoryState));
  const ready=outgoing==='OK'&&incoming==='OK';
  const diagnostic='ANNUAIRE_BQ_'+outgoing+'_TR_'+incoming;
  progress(ready?'ANNUAIRE_OK':diagnostic);
  if(mode!=='LIRE'&&!ready)return diagnostic;
  if(mode==='CONTROLER'||mode==='TESTER'){
    const validation=await validatePair(docs,request);
    if(validation!=='CONTROLE_OK')return validation;
    progress(validation);
    if(mode==='CONTROLER')return 'OK_CONTROLE';
  }
  const seen={};
  async function snapshot(){
    const ids=await session.locate(docs);
    if(resumeInvoice&&(ids.out.invoice!==resumeInvoice.out||ids.in.invoice!==resumeInvoice.in))
      throw Error('SUPERPDP_INVOICE_BINDING');
    const all=[...Object.values(ids.out),...Object.values(ids.in)];
    if(all.length!==new Set(all).size)throw Error('SUPERPDP_INCONSISTENT_PAIR');
    for(const kind of ['invoice','negative']){
      const record=docs[kind];
      if(ids.in[kind]&&!ids.out[kind])throw Error('SUPERPDP_INCONSISTENT_PAIR');
      for(const side of ['out','in']){
        const id=ids[side][kind],key=side+kind;
        if(seen[key]&&seen[key]!==id)throw Error('SUPERPDP_RECEIPT_CONFLICT');
        if(id)seen[key]=id;
        record[side]=id;
      }
    }
  }
  async function deposit(kind){
    if(kind==='invoice'&&(mode!=='TESTER'||resumeInvoice))throw Error('SUPERPDP_INVOICE_BINDING');
    if(kind==='negative'&&mode!=='REJET')throw Error('SUPERPDP_CONFIGURATION');
    const record=docs[kind];
    const reply=await session.submit({...record,requireReference:true,claimOnce:async binding=>
      (await claimOnce(binding))===true});
    if(reply.state==='rejected')return 'REFUS_HTTP';
    if(reply.state!=='submitted')return 'DEPOT_INCERTAIN';
    seen['out'+kind]=reply.providerDocumentId;
    return 'DEPOSE';
  }
  await snapshot();
  const {invoice,negative}=docs;
  if(!invoice.out){
    if(!ready)return diagnostic;
    if(mode!=='TESTER'||negative.out)return 'FACTURE_ABSENTE';
    progress('DEPOT_300');
    const status=await deposit('invoice');
    if(status!=='DEPOSE')return status;
  }
  // Both journals describe one payment. Require a single matching receipt
  // on each side before success, and no payment signal on either side before
  // reserving the only possible write. A lagging side can only be reread.
  async function checkCopies(){
    if(!invoice.in||!invoice.out)return 'ATTENTE_REMISE';
    const results=[];
    let delivered=true;
    for(const side of ['out','in']){
      const record=side==='in'?buyerInvoice(invoice):invoice;
      const copy=await inspectSandboxCopy(session[side],{invoice:record,totalWithVat:'300.00'},
        'invoice',side,undefined,paymentDigest);
      if(copy.state==='review')return 'VERIFIER_FACTURE';
      if(copy.state!=='verified')delivered=false;
      results.push(paymentResult(copy.events));
    }
    if(results.includes('VERIFIER_FACTURE'))return 'VERIFIER_FACTURE';
    if(results.includes('VERIFIER_75'))return 'VERIFIER_75';
    if(results[0]!==results[1])return 'DECALAGE_75';
    if(!delivered)return results[0]==='ATTENTE_75'?'ATTENTE_REMISE':'VERIFIER_75';
    return results[0];
  }
  let status=await checkCopies();
  for(const ms of [1000,2000,4000,8000,10000]){
    if(status!=='ATTENTE_REMISE')break;
    await wait(ms);
    await snapshot();
    status=await checkCopies();
  }
  if(status==='DECALAGE_75')return 'VERIFIER_75';
  if(status!=='ATTENTE_75'&&status!=='OK_75')return status;
  progress('REMISE_OK');
  if(status==='ATTENTE_75'&&['TESTER','REPRENDRE'].includes(mode)&&!negative.out){
    // Re-read the seller's complete history immediately before reservation.
    const history=await events(session,invoice);
    const latest=paymentResult(history);
    if(latest!=='ATTENTE_75')return latest==='OK_75'?'VERIFIER_75':latest;
    if(!['fr:200','fr:201','fr:202','fr:203'].every(c=>history.some(e=>e.code===c)))return 'ATTENTE_REMISE';
    if(history.some(e=>!e.code.startsWith('api:')&&!e.code.startsWith('ppf:')&&
        !['fr:200','fr:201','fr:202','fr:203','fr:204','fr:205'].includes(e.code)))return 'VERIFIER_FACTURE';
    const payload={invoice_id:invoice.out,status_code:'fr:212',details:[{reported_data:[
      {amount:'75.00',currency_code:'EUR',type_code:'MEN',value_percent:'20.0',date:day},
    ]}]};
    const lock={externalId:paymentKey,companyId:seller,hash:digest(JSON.stringify(payload))};
    if((await claimOnce(lock))!==true)return 'ATTENTE_75';
    progress('DECLARATION_75');
    try{
      const response=await postPayment(payload);
      if(response.status===400)return 'REFUS_75';
    }catch{ /* Only a later GET can confirm an ambiguous write. */ }
    for(const ms of [1000,2000,4000,8000]){
      await wait(ms);
      status=await checkCopies();
      if(status!=='ATTENTE_75'&&status!=='DECALAGE_75')break;
    }
    if(status==='DECALAGE_75')return 'VERIFIER_75';
  }
  if(status!=='OK_75')return status;
  progress(status);
  if(!negative.out){
    if(mode!=='REJET')return ready?'OK_75':'OK_75_ANNUAIRE_A_VERIFIER';
    // Recheck the two controls only for a separately requested negative test.
    const validation=await validatePair(docs,request);
    if(validation!=='CONTROLE_OK')return validation;
    progress(validation);
    const result=await deposit('negative');
    if(result!=='DEPOSE')return result==='REFUS_HTTP'?'REFUS_HTTP_NEGATIF':'NEGATIF_INCERTAIN';
    negative.out=seen.outnegative;
  }
  for(const ms of [0,1000,2000,4000,8000]){
    if(ms)await wait(ms);
    const codes=(await events(session,negative)).map(e=>e.code);
    if(negative.in||codes.some(c=>c!=='api:uploaded'&&!isRejection(c)))return 'VERIFIER_NEGATIF';
    if(codes.some(isRejection)){
      // The buyer's list from before the negative submission is stale.
      // Rebind both copies and reject a late delivery of this test document.
      await snapshot();
      if(negative.in)return 'VERIFIER_NEGATIF';
      const original=await session.out.get('invoices/'+negative.out+'?format=original');
      if(!await matchOriginal(original,negative.proof))return 'VERIFIER_NEGATIF';
      return 'OK_75_REJET';
    }
  }
  return 'ATTENTE_REJET';
}
