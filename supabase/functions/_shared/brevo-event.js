const aliases = { unique_opened: 'opened', uniqueopened: 'opened', first_opening: 'opened', first_open: 'opened', clicked: 'click', hardbounce: 'hard_bounce', softbounce: 'soft_bounce', unsubscribe: 'unsubscribed' };
const supported = new Set(['delivered', 'opened', 'click', 'soft_bounce', 'hard_bounce', 'blocked', 'invalid', 'deferred', 'error', 'spam', 'unsubscribed']);
export const isSupportedBrevoEvent = event => supported.has(aliases[String(event || '').trim().toLowerCase()] || String(event || '').trim().toLowerCase());
export function parseBrevoEvent(payload) {
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') return null;
  const raw = String(payload.event || '').trim().toLowerCase();
  const event = aliases[raw] || raw;
  if (!supported.has(event)) return null;
  const milliseconds = Number(payload.ts_epoch || 0);
  const seconds = Number(payload.ts_event || payload.ts || 0);
  const epoch = milliseconds > 0 ? milliseconds : seconds * 1000;
  if (!Number.isFinite(epoch) || epoch <= 0 || !Number.isFinite(new Date(epoch).getTime())) return null;
  const custom = String(payload['X-Mailin-custom'] || '');
  const logId = custom.match(/(?:formaplane|clementplane)_log_id:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:;|$)/i)?.[1] || null;
  return { event, occurredAt: new Date(epoch).toISOString(), logId, providerMessageId: String(payload['message-id'] || '').trim() || null };
}
