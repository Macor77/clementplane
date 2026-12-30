import { withTextAlternative } from '../../supabase/functions/_shared/transactional-email.js';
import { describe, it, expect, vi } from 'vitest';
import { deliveryFingerprint, deliverySender, sendWithDeliveryGuard } from '../../supabase/functions/_shared/email-delivery-guard.js';
import { parseBrevoEvent } from '../../supabase/functions/_shared/brevo-event.js';
const payload = { sender: { email: 'contact@clementplane.fr' }, to: [{ email: 'test@example.invalid' }], subject: 'Test', htmlContent: '<p>Hello</p>' };
const setup = (reservation = { allowed: true }) => {
  const db = { rpc: vi.fn(async name => ({ data: name === 'reserve_email_delivery' ? reservation : true, error: null })) };
  const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ messageId: '<message>' }), { status: 201 }));
  return { db, fetchImpl, enabled: true, logId: '00000000-0000-4000-8000-000000000001', stream: 'essential', payload, apiKey: 'fixture' };
};
describe('delivery transport guard', () => {
  it('reserves and records acceptance before returning, binds recipient, disables redirects', async () => {
    const args = setup(); const result = await sendWithDeliveryGuard(args);
    expect(result.status).toBe(201);
    expect(args.db.rpc.mock.calls.map(x => x[0])).toEqual(['reserve_email_delivery', 'finish_email_delivery']);
    expect(args.db.rpc.mock.calls[0][1].p_recipient_email).toBe('test@example.invalid');
    expect(args.db.rpc.mock.calls[1][1].p_outcome).toBe('accepted');
    expect(args.fetchImpl.mock.calls[0][1].redirect).toBe('error');
  });
  it.each(['stream_paused', 'recipient_suppressed', 'hourly_limit', 'daily_limit', 'duplicate_or_uncertain', 'already_reserved'])('never sends when %s', async reason => {
    const args = setup({ allowed: false, reason });
    expect((await sendWithDeliveryGuard(args)).status).toBe(409);
    expect(args.fetchImpl).not.toHaveBeenCalled();
  });
  it('does not send if reservation storage fails', async () => {
    const args = setup(); args.db.rpc.mockResolvedValue({ error: new Error('offline') });
    await expect(sendWithDeliveryGuard(args)).rejects.toThrow('DELIVERY_STATE_UNAVAILABLE');
    expect(args.fetchImpl).not.toHaveBeenCalled();
  });
  it.each([() => { throw new Error('timeout'); }, () => new Response('broken', { status: 503 }), () => new Response('{}', { status: 201 })])('keeps network or provider ambiguity uncertain without retry', async response => {
    const args = setup(); args.fetchImpl.mockImplementation(response);
    await expect(sendWithDeliveryGuard(args)).rejects.toThrow();
    expect(args.fetchImpl).toHaveBeenCalledTimes(1);
    expect(args.db.rpc.mock.calls.at(-1)[1].p_outcome).toBe('uncertain');
  });
  it('records an explicit 429 rejection without retry', async () => {
    const args = setup(); args.fetchImpl.mockResolvedValue(new Response('{}', { status: 429 }));
    expect((await sendWithDeliveryGuard(args)).status).toBe(409);
    expect(args.db.rpc.mock.calls.at(-1)[1].p_outcome).toBe('failed');
    expect(args.fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('never retries an accepted request whose journal could not be finalized', async () => {
    const args = setup(); args.db.rpc.mockImplementation(async name => name === 'reserve_email_delivery' ? { data: { allowed: true } } : { error: new Error('offline') });
    await expect(sendWithDeliveryGuard(args)).rejects.toThrow('DELIVERY_STATE_UNAVAILABLE');
    expect(args.fetchImpl).toHaveBeenCalledTimes(1);
  });
  it('requires dedicated configured senders and single-recipient delivery', async () => {
    for (const stream of ['news', 'billing', 'billing_reminders']) {
      const args = { ...setup(), stream }; await expect(sendWithDeliveryGuard(args)).rejects.toThrow('DELIVERY_SENDER_NOT_CONFIGURED');
      expect(args.fetchImpl).not.toHaveBeenCalled();
    }
    expect(deliverySender('news', 'nouveautes@actualites.clementplane.fr').email).toContain('@actualites.');
    expect(deliverySender('billing_reminders', 'facturation@factures.clementplane.fr').email).toContain('@factures.');
    const args = { ...setup(), payload: { ...payload, cc: [{ email: 'other@example.invalid' }] } };
    await expect(sendWithDeliveryGuard(args)).rejects.toThrow('DELIVERY_SINGLE_RECIPIENT_REQUIRED');
    expect(args.fetchImpl).not.toHaveBeenCalled();
  });
  it('ignores attempt tracking identifiers for duplicate content fingerprint', async () => {
    expect(await deliveryFingerprint({ ...payload, headers: { 'X-Mailin-custom': 'log:A' } })).toBe(await deliveryFingerprint({ ...payload, headers: { 'X-Mailin-custom': 'log:B' } }));
    expect(await deliveryFingerprint(payload)).not.toBe(await deliveryFingerprint({ ...payload, htmlContent: 'different' }));
  });
  it('transports real text alternative through the guard with action links preserved', async () => {
    const args = { ...setup(), payload: withTextAlternative({ ...payload, htmlContent: '<p>Bonjour</p><a href="https://app.clementplane.fr/mission?id=test">Mission</a>' }) };
    await sendWithDeliveryGuard(args);
    const sent = JSON.parse(args.fetchImpl.mock.calls[0][1].body);
    expect(sent.textContent).toContain('Bonjour');
    expect(sent.textContent).toContain('https://app.clementplane.fr/mission?id=test');
  });
  it('keeps legacy deployment compatible while guard flag is disabled', async () => {
    const args = { ...setup(), enabled: false };
    expect((await sendWithDeliveryGuard(args)).status).toBe(201);
    expect(args.db.rpc).not.toHaveBeenCalled();
  });
});
describe('Brevo event parsing', () => {
  it('normalizes event aliases and second/millisecond timestamps', () => {
    for (const [event, expected] of [['hardBounce', 'hard_bounce'], ['soft_bounce', 'soft_bounce'], ['uniqueOpened', 'opened'], ['spam', 'spam']]) {
      expect(parseBrevoEvent({ event, ts_event: 1798646400 }).event).toBe(expected);
      expect(parseBrevoEvent({ event, ts_epoch: 1798646400000 }).occurredAt).toBe('2026-12-30T16:00:00.000Z');
    }
  });
  it('rejects invalid or missing timestamps rather than deduplicating on receipt time', () => {
    for (const value of [null, [], { event: 'spam' }, { event: 'spam', ts: Infinity }, { event: 'unknown', ts: 1 }]) expect(parseBrevoEvent(value)).toBeNull();
  });
});
