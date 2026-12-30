// Server-only adapter. Flag is supplied by the edge entry point, never by HTTP input.
export class DeliveryGuardError extends Error {
  constructor(code) { super(code); this.name = 'DeliveryGuardError'; this.code = code; }
}
const checked = async (result) => {
  const { data, error } = await result;
  if (error) throw new DeliveryGuardError('DELIVERY_STATE_UNAVAILABLE');
  return data;
};

export const deliveryFingerprint = async (payload) => {
  // Exclude the per-attempt tracking header from the stable content identity.
  const identity = JSON.stringify({ to: payload.to, cc: payload.cc, bcc: payload.bcc, subject: payload.subject,
    htmlContent: payload.htmlContent, textContent: payload.textContent, attachment: payload.attachment });
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity));
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
};

export const deliverySender = (stream, configured) => {
  if (stream === 'essential') return { name: 'Clementplane', email: 'contact@clementplane.fr' };
  const email = String(configured || '').trim().toLowerCase();
  const expectedDomain = stream === 'news' ? 'actualites.clementplane.fr' : ['billing', 'billing_reminders'].includes(stream) ? 'factures.clementplane.fr' : '';
  if (!expectedDomain || !new RegExp(`^[a-z0-9._+-]+@${expectedDomain.replaceAll('.', '\\.')}$`).test(email)) {
    throw new DeliveryGuardError('DELIVERY_SENDER_NOT_CONFIGURED');
  }
  return { name: 'Clementplane', email };
};

export async function sendWithDeliveryGuard({ db, logId, stream, payload, apiKey, enabled = false, senderEmail, fetchImpl = fetch }) {
  let body = payload;
  if (enabled) {
    const sender = deliverySender(stream, senderEmail);
    if (!logId || payload.to?.length !== 1 || payload.cc?.length || payload.bcc?.length) throw new DeliveryGuardError('DELIVERY_SINGLE_RECIPIENT_REQUIRED');
    body = { ...payload, sender, headers: { ...payload.headers, 'X-Mailin-custom': `formaplane_log_id:${logId}` } };
    const reservation = await checked(db.rpc('reserve_email_delivery', {
      p_log_id: logId, p_stream: stream, p_fingerprint: await deliveryFingerprint(body), p_recipient_email: payload.to[0].email,
    }));
    if (!reservation?.allowed) {
      return new Response(JSON.stringify({ code: 'DELIVERY_BLOCKED', reason: reservation?.reason || 'not_reserved' }), {
        status: 409, headers: { 'content-type': 'application/json' },
      });
    }
  }
  let response;
  try {
    response = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', redirect: 'error', headers: { accept: 'application/json', 'api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
    if (!enabled) return response;
    let provider;
    try { provider = await response.clone().json(); } catch { provider = null; }
    const messageId = typeof provider?.messageId === 'string' && provider.messageId.trim() ? provider.messageId : null;
    const outcome = response.ok && messageId ? 'accepted' : (!response.ok && response.status >= 400 && response.status < 500 && response.status !== 408 ? 'failed' : 'uncertain');
    const finished = await checked(db.rpc('finish_email_delivery', { p_log_id: logId, p_outcome: outcome, p_provider_message_id: messageId }));
    if (!finished) throw new DeliveryGuardError('DELIVERY_STATE_UNAVAILABLE');
    if (response.status === 429) return new Response(JSON.stringify({ code: 'DELIVERY_BLOCKED', reason: 'provider_rate_limited_review_required' }), { status: 409, headers: { 'content-type': 'application/json' } });
    if (outcome === 'uncertain') throw new DeliveryGuardError('DELIVERY_UNCERTAIN');
    return response;
  } catch (error) {
    if (enabled && !response) {
      // The request may already have reached the provider. Keep it reserved if storage is unavailable.
      await checked(db.rpc('finish_email_delivery', { p_log_id: logId, p_outcome: 'uncertain', p_provider_message_id: null }));
    }
    throw error;
  }
}
