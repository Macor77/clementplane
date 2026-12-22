/** Independent read-only cross-check. Manual uploads have no Clementplane
 * external_id, so these results must never be attached to a dispatch attempt.
 */
import {openSandboxReaders} from './superpdp-check.mjs';
import {readEventPage,unpairedFiscalNotice} from './superpdp-events.mjs';
import {matchOriginal} from './superpdp-original.mjs';

const positive = value => Number.isSafeInteger(value) && value>0;
const validDoc = d => positive(d?.in) && positive(d.out) && typeof d.number==='string' && d.number.trim() &&
  Array.isArray(d.proof) && d.proof.length===3 && Array.from(d.proof).every((candidate,i)=>
    candidate?.form===['exact','xml','xml-lf'][i] && positive(candidate.size) &&
    candidate.size===d.proof[0].size+[0,38,39][i] &&
    typeof candidate.sha256==='string' && /^[a-f0-9]{64}$/.test(candidate.sha256));
const price = value => typeof value==='string' && value.length<=40 && /^(?:0|[1-9]\d*)(?:\.\d{1,2}0*)?$/.test(value)
  ? value.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'') : null;

async function history(get,id,direction,journal) {
  const codes=new Set();
  let after=0;
  for(let page=0;page<10;page++){
    const {events,nextCursor}=await readEventPage(get,id,after,journal?.paymentDigest);
    if(page>0&&!events.length)throw Error('SUPERPDP_INVALID_PAGE');
    if(journal)journal.events.push(...events);
    for(const event of events)codes.add(event.code);
    if(nextCursor===null){
      if(unpairedFiscalNotice(codes)==='decision')return 'review';
      if([...codes].some(code=>['api:rejected','api:invalid','fr:206','fr:207','fr:208','fr:210','fr:213','fr:501'].includes(code)
         || /^ppf:.*-rejected$/.test(code)))return 'review';
      const required=direction==='out'?['fr:200','fr:201','fr:202','fr:203']:['fr:202','fr:203'];
      return required.every(code=>codes.has(code))?'verified':'pending';
    }
    after=nextCursor;
  }
  throw Error('page limit');
}

export async function inspectSandboxCopy(reader,manifest,kind,direction,readNumbered=read=>read(),paymentDigest) {
  const record=manifest[kind], id=record[direction];
  const credit=kind==='credit';
  let stage='DOCUMENT';
  try {
    const doc=await readNumbered(async()=>{
      const copy=await reader.get('invoices/'+id);
      if(copy?.id!==id || copy.company_id!==reader.id || copy.direction!==direction ||
         (direction==='out' && record.externalId!==undefined && copy.external_id!==record.externalId))throw Error();
      return copy;
    });
    const en=doc?.en_invoice;
    if(en?.number!==record.number || en.type_code!==(credit?381:380) || en.currency_code!=='EUR' ||
       price(en.totals?.total_with_vat)!==price(manifest.totalWithVat) ||
       (credit && (en.preceding_invoice_references?.length!==1 ||
          en.preceding_invoice_references[0]?.reference!==manifest.invoice.number)))throw Error();
    stage='ORIGINAL';
    const form=await matchOriginal(await reader.get('invoices/'+id+'?format=original'),record.proof);
    if(!form)throw Error();
    stage='EVENTS';
    // The payment pilot needs every occurrence on each copy. A set of codes
    // would hide duplicate receipts. Never return the raw provider details.
    const journal=paymentDigest?{paymentDigest,events:[]}:null;
    const state=await history(reader.get,id,direction,journal);
    return journal?{form,state,events:journal.events}:{form,state};
  } catch(error) {
    // Drop response bodies, headers, URLs and transport messages.
    if(error?.message==='SUPERPDP_MISSING_NUMBER')throw Error('SUPERPDP_MISSING_NUMBER');
    throw Error('SUPERPDP_'+kind.toUpperCase()+'_'+direction.toUpperCase()+'_'+stage);
  }
}

export async function checkSandboxExchange({seller,buyer,request,manifest}){
  const {invoice,credit,totalWithVat}=manifest??{};
  if(!positive(seller?.companyId)||!positive(buyer?.companyId)||!validDoc(invoice)||!validDoc(credit)||
     !price(totalWithVat)||price(totalWithVat)==='0'||invoice.number===credit.number||
     invoice.proof[0].sha256===credit.proof[0].sha256||
     new Set([invoice.out,invoice.in,credit.out,credit.in]).size!==4)throw Error('SUPERPDP_CONFIGURATION');
  const readers=await openSandboxReaders({seller,buyer,request});
  const checks=[];
  for(const kind of ['invoice','credit']){
    for(const direction of ['out','in'])checks.push(await inspectSandboxCopy(readers[direction],manifest,kind,direction));
  }
  const states=checks.map(c=>c.state);
  return {state:states.includes('review')?'review':states.includes('pending')?'pending':'verified',
    forms:checks.map(c=>c.form)};
}
