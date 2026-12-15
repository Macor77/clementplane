/** Server-side adapter for the SUPER PDP 1.43.0.beta contract.
 * The caller resolves the company binding and credentials for the authorized issuer.
 * Transport and credentials must be injected; nothing is connected to the application.
 */
import { createHash } from 'node:crypto';
import {matchOriginal, originalProof} from './superpdp-original.mjs';

const externalReference = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const base = 'https://api.superpdp.tech/v1.beta/';

function positiveId(value) {
  return Number.isSafeInteger(value) && value > 0;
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

  // The list API has no external_id filter. Look through outgoing invoices before
  // attributing an original, including pages after the first matching reference.
  async function findOriginal(token, externalId, xml) {
    const pending = reason => ({ state: 'reconciliation_required', reason });
    const deadline = AbortSignal.timeout(60000);
    const query = new URLSearchParams({ direction: 'out', order: 'asc', limit: '1000' });
    let cursor = 0;
    let matchId, count;
    let seen = 0;
    try {
      while (true) {
        deadline.throwIfAborted();
        const response = await get('invoices?' + query, token, 'application/json', deadline);
        const page = await response.json();
        // count covers all pages. A moving or incomplete listing cannot prove uniqueness.
        if (response.status !== 200 || !Array.isArray(page?.data) || page.data.length > 1000 ||
            !Number.isSafeInteger(page.count) || page.count < 0 ||
            (count !== undefined && count !== page.count) || page.has_before !== (cursor > 0)) {
          return pending('invalid_page');
        }
        count = page.count;
        seen += page.data.length;
        if (seen > count || page.has_after !== (seen < count) || (page.has_after && !page.data.length)) {
          return pending('invalid_page');
        }
        for (const invoice of page.data) {
          if (!positiveId(invoice?.id) || invoice.id <= cursor ||
              invoice.company_id !== expectedCompanyId || invoice.direction !== 'out') {
            return pending('invalid_page');
          }
          cursor = invoice.id;
          if (invoice.external_id === externalId) {
            if (matchId) return pending('duplicate_reference');
            matchId = invoice.id;
          }
        }
        if (!page.has_after) break;
        query.set('starting_after_id', String(cursor));
      }
      if (!matchId) return pending('reference_not_found');

      const original = await get('invoices/' + matchId + '?format=original', token, 'application/xml', deadline);
      if (!await matchOriginal(original, originalProof(xml))) return pending('original_mismatch');
      return { state: 'submitted', providerDocumentId: matchId };
    } catch {
      return pending('lookup_unavailable');
    }
  }

  const provider = {
    async submitInvoice({xml,externalId,expectedHash,claimOnce,requireReference=false}) {
      if (typeof xml!=='string' || !xml.includes('Simulation Clementplane') ||
          typeof externalId!=='string' || !externalReference.test(externalId) ||
          typeof claimOnce!=='function') throw new Error('BILLING_PROVIDER_INVALID_DOCUMENT');
      const hash=createHash('sha256').update(xml,'utf8').digest('hex');
      if(hash!==expectedHash)throw new Error('BILLING_PROVIDER_ARCHIVE_MISMATCH');
      const token=await sandboxToken();
      // This callback commits the unique attempt BEFORE the first possible POST.
      if (!await claimOnce({externalId,companyId:expectedCompanyId,hash})) {
        return findOriginal(token, externalId, xml);
      }
      const query=new URLSearchParams({external_id:externalId,processing_rule:'B2B'});
      try {
        const response=await request(base+'invoices?'+query,{method:'POST',redirect:'error',cache:'no-store',
          headers:{Accept:'application/json','Content-Type':'application/xml',Authorization:'Bearer '+token},
          signal:AbortSignal.timeout(8000),body:xml});
        if(response.status===400)return {state:'rejected'};
        if(!response.ok)return {state:'reconciliation_required'};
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
      const query = new URLSearchParams({ invoice_id: String(providerDocumentId), limit: '100' });
      if (afterId) query.set('starting_after_id', String(afterId));
      const page = await read('invoice_events?' + query, token);
      if (!Array.isArray(page?.data) || page.data.length > 100 || typeof page.has_after !== 'boolean' || (page.has_after && !page.data.length)) {
        throw new Error('BILLING_PROVIDER_INVALID_PAGE');
      }
      let last = afterId;
      const events = page.data.map(event => {
        if (event?.invoice_id !== providerDocumentId || !positiveId(event.id) || event.id <= last ||
            typeof event.status_code !== 'string' || !event.status_code.trim() || event.status_code.length > 120 ||
            /[\r\n\0]/.test(event.status_code) || typeof event.created_at !== 'string' ||
            !/(Z|[+-]\d{2}:\d{2})$/i.test(event.created_at) || !Number.isFinite(Date.parse(event.created_at))) {
          throw new Error('BILLING_PROVIDER_INVALID_EVENT');
        }
        last = event.id;
        return { providerEventId: event.id, code: event.status_code, occurredAt: event.created_at };
      });
      return { events, nextCursor: page.has_after ? last : null };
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
        if (!events.length) return {afterId,hasMore:false};
        const saved=await savePage({companyId:expectedCompanyId,externalId,providerDocumentId,afterId,events});
        if (saved!==events.at(-1).providerEventId) throw new Error('BILLING_PROVIDER_CHECKPOINT');
        afterId=saved;
        if (nextCursor===null) return {afterId,hasMore:false};
      }
      return {afterId,hasMore:true};
    },
  };
  return provider;
}

export const createSuperPdpSandboxReader = createSuperPdpSandboxProvider;
