// A fiscal filing and its technical acknowledgement describe the same
// receipt. Neither supplies an amount, nor can either replace a fr:212.
export function receiptCount(codes){
  const count=code=>codes.filter(value=>value===code).length;
  const receipts=count('fr:212');
  if(count('ppf:payment-received')>receipts||count('ppf:payment-received-ack')>receipts)return null;
  return receipts;
}

// A file sent to the PPF is not itself a decision about the invoice.
// Check the complete history, not the order of the French and fiscal events.
export function unpairedFiscalNotice(codes) {
  if((codes.has('ppf:refused') && !codes.has('fr:210')) ||
     (codes.has('ppf:rejected') && !codes.has('fr:213')))return 'decision';
  if((codes.has('ppf:payment-received') || codes.has('ppf:payment-received-ack')) &&
     !codes.has('fr:212'))return 'payment';
  return null;
}

// Accept the provider's microseconds and numeric offsets. Date.parse alone
// can silently roll invalid civil dates or a 24:00 timestamp into tomorrow.
function timestamp(value){
  if(typeof value!=='string'||value.length>35)return false;
  const m=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/i.exec(value);
  if(!m||m[1].startsWith('0000-')||!Number.isFinite(Date.parse(value)))return false;
  return new Date(m[1]+'T00:00:00Z').toISOString().slice(0,10)===m[1];
}

// Both the sender's journal and the read-only buyer check use the same cursor rules.
export async function readEventPage(read, providerDocumentId, afterId, paymentDigest) {
  const positiveId = value => Number.isSafeInteger(value) && value > 0;
  if (!positiveId(providerDocumentId) || !Number.isSafeInteger(afterId) || afterId < 0) {
    throw new Error('BILLING_PROVIDER_INVALID_CURSOR_OR_DOCUMENT');
  }
  const query = new URLSearchParams({ invoice_id: String(providerDocumentId), limit: '100' });
  if (afterId) query.set('starting_after_id', String(afterId));
  const page = await read('invoice_events?' + query);
  if (!Array.isArray(page?.data) || page.data.length > 100 || typeof page.has_after !== 'boolean' || (page.has_after && !page.data.length)) {
    throw new Error('BILLING_PROVIDER_INVALID_PAGE');
  }
  let last = afterId;
  const events = page.data.map(event => {
    if (event?.invoice_id !== providerDocumentId || !positiveId(event.id) || event.id <= last ||
        typeof event.status_code !== 'string' || !event.status_code.trim() || event.status_code.length > 120 ||
        event.status_code!==event.status_code.trim()||/[\x00-\x1f\x7f]/.test(event.status_code)||
        !timestamp(event.created_at)) {
      throw new Error('BILLING_PROVIDER_INVALID_EVENT');
    }
    last = event.id;
    const stored={providerEventId:event.id,code:event.status_code,occurredAt:event.created_at};
    if(paymentDigest && stored.code==='fr:212')stored.paymentDigest=paymentDigest(event.details);
    return stored;
  });
  return { events, nextCursor: page.has_after ? last : null };
}
