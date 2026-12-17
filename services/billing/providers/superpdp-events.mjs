// A file sent to the PPF is not itself a decision about the invoice.
// Check the complete history, not the order of the French and fiscal events.
export function unpairedFiscalNotice(codes) {
  if((codes.has('ppf:refused') && !codes.has('fr:210')) ||
     (codes.has('ppf:rejected') && !codes.has('fr:213')))return 'decision';
  if((codes.has('ppf:payment-received') || codes.has('ppf:payment-received-ack')) &&
     !codes.has('fr:212'))return 'payment';
  return null;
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
        /[\x00-\x1f\x7f]/.test(event.status_code) || typeof event.created_at !== 'string' ||
        !/(Z|[+-]\d{2}:\d{2})$/i.test(event.created_at) || !Number.isFinite(Date.parse(event.created_at))) {
      throw new Error('BILLING_PROVIDER_INVALID_EVENT');
    }
    last = event.id;
    const stored={providerEventId:event.id,code:event.status_code,occurredAt:event.created_at};
    if(paymentDigest && stored.code==='fr:212')stored.paymentDigest=paymentDigest(event.details);
    return stored;
  });
  return { events, nextCursor: page.has_after ? last : null };
}
