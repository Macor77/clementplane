import { parseBrevoEvent, isSupportedBrevoEvent } from '../_shared/brevo-event.js';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const getBearerToken = (req: Request) => {
  const authorization = req.headers.get('Authorization') || '';
  if (!authorization.startsWith('Bearer ')) return '';
  return authorization.slice('Bearer '.length).trim();
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false }, 405);

  const expectedBearerSecret = Deno.env.get('BREVO_WEBHOOK_SECRET_V2') || '';
  const suppliedBearer = getBearerToken(req);

  if (!expectedBearerSecret || suppliedBearer !== expectedBearerSecret) {
    return json({ ok: false, message: 'Unauthorized' }, 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return json({ ok: false }, 500);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return json({ ok: false, message: 'Invalid JSON' }, 400);
  }

  const parsed = parseBrevoEvent(payload);
  if (!parsed && payload && !Array.isArray(payload) && typeof payload.event === 'string' && payload.event.trim() && !isSupportedBrevoEvent(payload.event)) return json({ ok: true, ignored: true });
  if (!parsed) return json({ ok: false, message: 'Invalid or unsupported event' }, 400);
  const { event, occurredAt, providerMessageId, logId: logIdFromHeader } = parsed;

  let log: any = null;
  if (logIdFromHeader) {
    const { data, error } = await admin
      .from('email_logs')
      .select('*')
      .eq('id', logIdFromHeader)
      .maybeSingle();
    if (error) return json({ ok: false, message: 'Event storage unavailable' }, 503);
    log = data;
  }

  if (!log && providerMessageId) {
    const { data, error } = await admin
      .from('email_logs')
      .select('*')
      .eq('provider_message_id', providerMessageId)
      .maybeSingle();
    if (error) return json({ ok: false, message: 'Event storage unavailable' }, 503);
    log = data;
  }

  if (!log) return json({ ok: true, ignored: true });

  if (Deno.env.get('EMAIL_DELIVERY_GUARDS_ENABLED') === 'true') {
    const { data: recorded, error } = await admin.rpc('record_email_provider_event', {
      p_log_id: log.id, p_event: event, p_occurred_at: occurredAt,
      p_provider_message_id: providerMessageId,
    });
    if (error) return json({ ok: false, message: 'Event storage unavailable' }, 503);
    if (recorded?.duplicate) return json({ ok: true, duplicate: true });
  } else {
  const statusByEvent: Record<string, string> = {
    delivered: 'delivered',
    soft_bounce: 'soft_bounce',
    hard_bounce: 'hard_bounce',
    blocked: 'blocked',
    invalid: 'invalid',
    deferred: 'deferred',
    error: 'failed',
  };

  const nextStatus = statusByEvent[event];

  const update: Record<string, unknown> = {
    last_provider_event: event,
    last_provider_event_at: occurredAt,
    metadata: {
      ...(log.metadata || {}),
      last_brevo_event: event,
      last_brevo_event_at: occurredAt,
      last_brevo_reason: payload.reason || null,
    },
  };

  if (nextStatus) update.status = nextStatus;
  if (event === 'delivered' && !log.delivered_at) {
    update.delivered_at = occurredAt;
  }
  if (event === 'opened' && !log.opened_at) {
    update.opened_at = occurredAt;
  }
  if (event === 'click' && !log.clicked_at) {
    update.clicked_at = occurredAt;
  }

  if (
    ['soft_bounce', 'hard_bounce', 'blocked', 'invalid', 'error']
      .includes(event)
  ) {
    update.error_message =
      String(payload.reason || event).slice(0, 1000);
    update.failed_at = occurredAt;
  }

  const { error: updateError } = await admin
    .from('email_logs')
    .update(update)
    .eq('id', log.id);
  if (updateError) return json({ ok: false, message: 'Event storage unavailable' }, 503);
  }

  if (
    log.related_entity_type === 'mission_formateur' &&
    log.related_entity_id &&
    [
      'delivered',
      'opened',
      'click',
      'soft_bounce',
      'hard_bounce',
      'blocked',
      'invalid',
      'error',
    ].includes(event)
  ) {
    const { data: mf } = await admin
      .from('mission_formateurs')
      .select('id, mission_id, formateur_id, statut')
      .eq('id', log.related_entity_id)
      .maybeSingle();

    if (mf) {
      const actionByEvent: Record<string, string> = {
        delivered: 'email_delivered',
        opened: 'email_opened',
        click: 'email_clicked',
      };
      const action =
        actionByEvent[event] || 'email_delivery_failed';

      const { data: existing } = await admin
        .from('mission_trainer_history')
        .select('id')
        .eq('mission_formateur_id', mf.id)
        .eq('action', action)
        .contains('details', {
          email_log_id: log.id,
          brevo_event: event,
        })
        .limit(1);

      if (!existing?.length) {
        await admin
          .from('mission_trainer_history')
          .insert({
            mission_id: mf.mission_id,
            trainer_id: mf.formateur_id,
            mission_formateur_id: mf.id,
            action,
            previous_status: mf.statut,
            new_status: mf.statut,
            actor_type: 'system',
            actor_display_name: 'Clementplane',
            details: {
              email_log_id: log.id,
              brevo_event: event,
              recipient_email: log.recipient_email,
              reason: payload.reason || null,
            },
            created_at: occurredAt,
          });
      }
    }
  }

  return json({ ok: true });
});
