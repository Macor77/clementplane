/** Server-side, read-only adapter for the SUPER PDP 1.42.0.beta contract.
 * The caller resolves the company binding and credentials for the authorized issuer.
 * Transport and credentials must be injected; nothing is connected to the application.
 */
const base = 'https://api.superpdp.tech/v1.beta/';

function positiveId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function createSuperPdpSandboxReader({ expectedCompanyId, getAccessToken, request }) {
  if (!positiveId(expectedCompanyId) || typeof getAccessToken !== 'function' || typeof request !== 'function') {
    throw new Error('BILLING_PROVIDER_CONFIGURATION');
  }

  async function read(path, token) {
    const response = await request(base + path, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
    });
    if (!response.ok) throw new Error('BILLING_PROVIDER_HTTP_' + response.status);
    return response.json();
  }

  return {
    async readDocumentEvents({ providerDocumentId, afterId = 0 }) {
      if (!positiveId(providerDocumentId) || !Number.isSafeInteger(afterId) || afterId < 0) {
        throw new Error('BILLING_PROVIDER_INVALID_CURSOR_OR_DOCUMENT');
      }
      const token = await getAccessToken();
      if (typeof token !== 'string' || !token.trim()) throw new Error('BILLING_PROVIDER_CREDENTIALS');
      const company = await read('companies/me', token);
      if (company?.env !== 'sandbox' || company.id !== expectedCompanyId) {
        throw new Error('BILLING_PROVIDER_SANDBOX_IDENTITY');
      }
      const invoice = await read('invoices/' + providerDocumentId, token);
      if (invoice?.company_id !== expectedCompanyId || invoice.id !== providerDocumentId || invoice.direction !== 'out') {
        throw new Error('BILLING_PROVIDER_DOCUMENT_UNAVAILABLE');
      }
      const query = new URLSearchParams({ invoice_id: String(providerDocumentId), limit: '100' });
      if (afterId) query.set('starting_after_id', String(afterId));
      const page = await read('invoice_events?' + query, token);
      if (!Array.isArray(page?.data) || typeof page.has_after !== 'boolean' || (page.has_after && !page.data.length)) {
        throw new Error('BILLING_PROVIDER_INVALID_PAGE');
      }
      let last = afterId;
      const events = page.data.map(event => {
        if (event.invoice_id !== providerDocumentId || !positiveId(event.id) || event.id <= last ||
            typeof event.status_code !== 'string' || !Number.isFinite(Date.parse(event.created_at))) {
          throw new Error('BILLING_PROVIDER_INVALID_EVENT');
        }
        last = event.id;
        return { providerEventId: event.id, code: event.status_code, occurredAt: event.created_at };
      });
      return { events, nextCursor: page.has_after ? last : null };
    },
  };
}
