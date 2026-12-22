/** Server-side adapter for the SUPER PDP 1.45.0.beta contract.
 * The caller resolves the company binding and credentials for the authorized issuer.
 * Transport and credentials must be injected; nothing is connected to the application.
 */
import { createHash } from 'node:crypto';
import {readEventPage} from './superpdp-events.mjs';
import {matchOriginal, originalProof} from './superpdp-original.mjs';

const externalReference = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const base = 'https://api.superpdp.tech/v1.beta/';

function positiveId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

// Normalize only the ordinary EUR service payments produced by the preview.
// A malformed or incomplete receipt still blocks another preview. Keep its
// status but never infer the full invoice total or persist the provider notes.
function hundredths(value) {
  if(typeof value!=='string'||value.length>32)return null;
  const m=/^([0-9]{1,14})(?:\.([0-9]{1,2})0*)?$/.exec(value);
  if(!m)return null;
  const scaled=BigInt(m[1])*100n+BigInt((m[2]??'').padEnd(2,'0'));
  return scaled>0n?scaled:null;
}

export function paymentDigest(details) {
  if(!Array.isArray(details)||details.length!==1)return null;
  const rows=details[0]?.reported_data;
  if(!Array.isArray(rows)||!rows.length||rows.length>32)return null;
  const day=rows[0]?.date;
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return null;
  const date=new Date(day+'T00:00:00Z');
  if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day)return null;
  const bands=new Map();
  for(const row of rows){
    if(row?.date!==day||row.currency_code!=='EUR'||row.type_code!=='MEN'||
       (row.change!=null&&row.change!==false)||row.change_direction_code!=null)return null;
    const amount=hundredths(row.amount),rate=hundredths(row.value_percent);
    if(!amount||!rate||rate>10000n||bands.has(Number(rate)))return null;
    bands.set(Number(rate),amount);
  }
  const parts=[...bands].sort(([a],[b])=>a-b).map(([rate,amount])=>rate+':'+amount);
  return createHash('sha256').update(['fr:212','EUR','MEN',day,...parts].join('|')).digest('hex');
}

export function createSuperPdpSandboxProvider({ expectedCompanyId, getAccessToken, request }) {
  if (!positiveId(expectedCompanyId) || typeof getAccessToken !== 'function' || typeof request !== 'function') {
    throw new Error('BILLING_PROVIDER_CONFIGURATION');
  }

  async function get(path, token, accept = 'application/json', deadline) {
    const timeout = AbortSignal.timeout(8000);
    const response = await request(base + path, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: deadline ? AbortSignal.any([timeout, deadline]) : timeout,
      headers: { Accept: accept, Authorization: 'Bearer ' + token },
    });
    if (!response.ok) throw new Error('BILLING_PROVIDER_HTTP_' + response.status);
    if(response.status!==200||response.redirected||response.headers?.has('content-range'))
      throw Error('BILLING_PROVIDER_INCOMPLETE_RESPONSE');
    return response;
  }

  async function read(path, token) {
    return (await get(path, token)).json();
  }

  async function sandboxToken() {
    const token = await getAccessToken();
    if (typeof token !== 'string' || !token.trim()) throw new Error('BILLING_PROVIDER_CREDENTIALS');
    const company = await read('companies/me', token);
    if (company?.env !== 'sandbox' || company.id !== expectedCompanyId) {
      throw new Error('BILLING_PROVIDER_SANDBOX_IDENTITY');
    }
    return token;
  }

  // SUPER PDP has no external_id filter. Scan the entire list before concluding
  // that a reference is absent or unique, including after the first match.
  async function scan(token, direction, expand, visit, deadline) {
    const query=new URLSearchParams({direction,order:'asc',limit:'1000'});
    if (expand) query.append('expand[]','en_invoice');
    let cursor=0, count, seen=0;
    for (;;) {
      deadline.throwIfAborted();
      const response=await get('invoices?'+query,token,'application/json',deadline);
      const page=await response.json();
      if (response.status!==200 || !Array.isArray(page?.data) || page.data.length>1000 ||
          !Number.isSafeInteger(page.count) || page.count<0 ||
          (count!==undefined && count!==page.count) || page.has_before!==(cursor>0)) return 'invalid_page';
      count=page.count;
      seen+=page.data.length;
      if (seen>count || page.has_after!==(seen<count) || (page.has_after && !page.data.length)) return 'invalid_page';
      for(const doc of page.data){
        if(!positiveId(doc?.id) || doc.id<=cursor || doc.company_id!==expectedCompanyId ||
           doc.direction!==direction) return 'invalid_page';
        cursor=doc.id;
        const reason=await visit(doc);
        if(reason)return reason;
      }
      if(!page.has_after)return null;
      query.set('starting_after_id',String(cursor));
    }
  }

  async function findOriginal(token, externalId, xml) {
    const pending = reason => ({ state: 'reconciliation_required', reason });
    const deadline = AbortSignal.timeout(60000);
    let matchId;
    try {
      const problem=await scan(token,'out',false,doc=>{
        if(doc.external_id!==externalId)return;
        if(matchId)return 'duplicate_reference';
        matchId=doc.id;
      },deadline);
      if(problem)return pending(problem);
      if(!matchId)return pending('reference_not_found');
      const original=await get('invoices/'+matchId+'?format=original',token,'application/xml',deadline);
      if (!await matchOriginal(original, originalProof(xml))) return pending('original_mismatch');
      return {state:'submitted',providerDocumentId:matchId};
    } catch {
      return pending('lookup_unavailable');
    }
  }

  const provider = {
    // Sender UUIDs are local to the seller. Buyers match the number first,
    // then the complete original, accounting reference and event history.
    async locatePair(direction,records,readNumbered=read=>read()) {
      if(!['in','out'].includes(direction))throw Error('SUPERPDP_DIRECTION');
      const token=await sandboxToken();
      const found={};
      const deadline=AbortSignal.timeout(30000);
      const problem=await scan(token,direction,true,async doc=>{
        // Some list entries can omit the expanded invoice. An unreadable row
        // must never be treated as evidence that the planned number is free.
        const listed=doc.en_invoice?.number;
        if(listed==null || (typeof listed==='string' && !listed.trim()) || (direction==='out' && doc.external_id==null &&
           Object.values(records).some(r=>r.number===doc.en_invoice.number))){
          let reference=doc.external_id;
          doc=await readNumbered(async()=>{
            const response=await get('invoices/'+doc.id,token,'application/json',deadline);
            const full=await response.json();
            if(response.status!==200 || full?.id!==doc.id || full.company_id!==expectedCompanyId ||
               full.direction!==direction || (reference!=null && reference!==full.external_id) ||
               (typeof listed==='string' && listed.trim() && listed!==full.en_invoice?.number))
              throw Error('SUPERPDP_INVALID_PAGE');
            reference??=full.external_id;
            return full;
          });
        }
        const number=doc.en_invoice?.number;
        if(typeof number!=='string'||!number.trim())return 'missing_number';
        for(const [kind,expected] of Object.entries(records)){
          const sameNumber=number===expected.number;
          if(direction==='out' && sameNumber!==(doc.external_id===expected.externalId))return 'collision';
          if(!sameNumber)continue;
          if(found[kind])return 'duplicate_reference';
          found[kind]=doc.id;
        }
      },deadline);
      if(problem)throw Error('SUPERPDP_'+problem.toUpperCase());
      return found;
    },
    async submitInvoice({xml,externalId,expectedHash,claimOnce,requireReference=false}) {
      if (typeof xml!=='string' || !xml.includes('Simulation Clementplane') ||
          typeof externalId!=='string' || !externalReference.test(externalId) ||
          typeof claimOnce!=='function') throw new Error('BILLING_PROVIDER_INVALID_DOCUMENT');
      const hash=createHash('sha256').update(xml,'utf8').digest('hex');
      if(hash!==expectedHash)throw new Error('BILLING_PROVIDER_ARCHIVE_MISMATCH');
      const token=await sandboxToken();
      // This callback commits the unique attempt BEFORE the first possible POST.
      if ((await claimOnce({externalId,companyId:expectedCompanyId,hash}))!==true) {
        return findOriginal(token, externalId, xml);
      }
      const query=new URLSearchParams({external_id:externalId,processing_rule:'B2B'});
      try {
        const response=await request(base+'invoices?'+query,{method:'POST',redirect:'error',cache:'no-store',
          headers:{Accept:'application/json','Content-Type':'application/xml',Authorization:'Bearer '+token},
          signal:AbortSignal.timeout(8000),body:xml});
        if(response.redirected||response.headers?.has('content-range'))return {state:'reconciliation_required'};
        if(response.status===400)return {state:'rejected'};
        if(!response.ok||response.status===206)return {state:'reconciliation_required'};
        const invoice=await response.json();
        if(!positiveId(invoice.id)||invoice.company_id!==expectedCompanyId||invoice.direction!=='out'||
           ((requireReference||invoice.external_id!=null)&&invoice.external_id!==externalId))return {state:'reconciliation_required'};
        return {state:'submitted',providerDocumentId:invoice.id};
      }catch{return {state:'reconciliation_required'};}
    },
    async readDocumentEvents({ providerDocumentId, afterId = 0, externalId }) {
      if (!positiveId(providerDocumentId) || !Number.isSafeInteger(afterId) || afterId < 0) {
        throw new Error('BILLING_PROVIDER_INVALID_CURSOR_OR_DOCUMENT');
      }
      const token = await sandboxToken();
      const invoice = await read('invoices/' + providerDocumentId, token);
      if (invoice?.company_id !== expectedCompanyId || invoice.id !== providerDocumentId || invoice.direction !== 'out' ||
          (externalId !== undefined && invoice.external_id !== externalId)) {
        throw new Error('BILLING_PROVIDER_DOCUMENT_UNAVAILABLE');
      }
      return readEventPage(path=>read(path,token), providerDocumentId, afterId, paymentDigest);
    },
    // The operator supplies a committed, issuer-specific cursor and store. A failed
    // checkpoint aborts pagination. Restart from storage, never from an in-memory guess.
    async syncDocumentEvents({providerDocumentId,externalId,afterId=0,savePage,maxPages=10}) {
      if (typeof externalId!=='string' || !externalReference.test(externalId) ||
          typeof savePage!=='function' || !Number.isInteger(maxPages) || maxPages<1 || maxPages>100) {
        throw new Error('BILLING_PROVIDER_INVALID_SYNC');
      }
      for (let i=0;i<maxPages;i++) {
        const {events,nextCursor}=await provider.readDocumentEvents({providerDocumentId,externalId,afterId});
        if (!events.length){
          if(i>0)throw Error('BILLING_SANDBOX_INCOMPLETE');
          return {afterId,hasMore:false};
        }
        const saved=await savePage({companyId:expectedCompanyId,externalId,providerDocumentId,afterId,events,
          hasMore:nextCursor!==null});
        if (saved!==events.at(-1).providerEventId) throw new Error('BILLING_PROVIDER_CHECKPOINT');
        afterId=saved;
        if (nextCursor===null) return {afterId,hasMore:false};
      }
      return {afterId,hasMore:true};
    },
  };
  return provider;
}

// The status reader never exposes the submission path, even to its caller.
export function createSuperPdpSandboxReader(options){
  const {readDocumentEvents,syncDocumentEvents}=createSuperPdpSandboxProvider(options);
  return Object.freeze({readDocumentEvents,syncDocumentEvents});
}
