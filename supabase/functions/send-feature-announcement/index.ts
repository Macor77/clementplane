import { sendWithDeliveryGuard } from '../_shared/email-delivery-guard.js';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// A cached admin client may still send appBaseUrl. Never use it in delivered links.
const APP_URL = 'https://app.clementplane.fr';
const SENDER_EMAIL = 'contact@clementplane.fr';

const esc = (s: string) =>
  String(s || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const auth = req.headers.get('Authorization') || '';
    const url = Deno.env.get('SUPABASE_URL')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    const userClient = createClient(url, anon, {
      global: { headers: { Authorization: auth } },
    });

    const { data: admin, error: adminError } = await userClient.rpc('is_platform_admin');
    if (adminError || !admin) throw new Error('ADMIN_REQUIRED');

    const { data: authData, error: userError } = await userClient.auth.getUser();
    if (userError || !authData.user) throw new Error('AUTH_REQUIRED');
    const user = authData.user;

    const body = await req.json();
    const action = String(body.action || 'send');
    if (!['preview', 'test', 'send'].includes(action)) throw new Error('INVALID_ACTION');
    const subject = String(body.subject || '').trim();
    const message = String(body.message || '').trim();
    const audiences = Array.isArray(body.audiences) ? body.audiences : [];

    const serviceClient = createClient(url, service);

    // Le même calcul sert à l'aperçu et à l'envoi réel.
    const { data: payload, error: payloadError } = await userClient.rpc(
      'admin_feature_news_recipient_payload',
      { p_audiences: audiences },
    );
    if (payloadError) throw payloadError;

    if (action === 'preview') {
      return new Response(
        JSON.stringify({
          ok: true,
          selected_total: Number(payload?.selected_total || 0),
          eligible: Number(payload?.eligible || 0),
          unsubscribed_selected: Number(payload?.unsubscribed_selected || 0),
        }),
        { headers: { ...cors, 'content-type': 'application/json' } },
      );
    }

    if (!subject || !message) throw new Error('SUBJECT_MESSAGE_REQUIRED');

    const apiKey = Deno.env.get('BREVO_API_KEY');
    if (!apiKey) throw new Error('BREVO_API_KEY_MISSING');

    let recipients: any[] = [];

    if (action === 'test') {
      // Le test contient lui aussi le vrai parcours de désabonnement afin de pouvoir le vérifier.
      await serviceClient
        .from('feature_news_preferences')
        .upsert({ user_id: user.id }, { onConflict: 'user_id', ignoreDuplicates: true });

      const { data: preference, error: prefError } = await serviceClient
        .from('feature_news_preferences')
        .select('unsubscribe_token')
        .eq('user_id', user.id)
        .single();

      if (prefError) throw prefError;

      recipients = [{
        user_id: user.id,
        email: user.email,
        first_name: '',
        unsubscribe_token: preference.unsubscribe_token,
      }];
    } else {
      recipients = Array.isArray(payload?.recipients) ? payload.recipients : [];
    }

    let announcementId: string | null = null;

    if (action !== 'test') {
      const { data, error } = await serviceClient
        .from('feature_announcements')
        .insert({
          subject,
          message,
          audiences,
          eligible_count: recipients.length,
          created_by_user_id: user.id,
        })
        .select('id')
        .single();

      if (error) throw error;
      announcementId = data.id;
    }

    let sent = 0;
    let failed = 0;
    let uncertain = 0;
    let warnings = 0;

    for (const recipient of recipients) {
      const unsubscribeUrl =
        `${APP_URL}/desabonnement-nouveautes?token=${encodeURIComponent(recipient.unsubscribe_token)}`;

      const paragraphs = message
        .split(/\n+/)
        .filter(Boolean)
        .map((p: string) => `<p style="margin:0 0 16px">${esc(p)}</p>`)
        .join('');

      const html = `
        <div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#10234a;line-height:1.5">
<h1 style="font-size:24px;line-height:1.25;margin:0 0 20px">${esc(subject)}</h1>

          ${paragraphs}

          <p style="margin-top:28px">
            <a
              href="${APP_URL}"
              style="display:inline-block;border:1px solid #bfd0eb;color:#315b96;text-decoration:none;padding:9px 13px;border-radius:7px;font-weight:600;font-size:13px;background:#ffffff"
            >
              Se connecter à mon espace
            </a>
          </p>

          <hr style="border:0;border-top:1px solid #e5e7eb;margin:34px 0 18px">

          <p style="font-size:12px;color:#64748b;margin:0 0 10px">
            Vous recevez cet e-mail pour être informé(e) des mises à jour et nouveautés de Clementplane.
          </p>
          <p style="font-size:12px;color:#64748b;margin:0">
            Vous pouvez
            <a href="${unsubscribeUrl}" style="color:#475569;text-decoration:underline">
              vous désabonner des e-mails de nouveautés Clementplane
            </a>.
            Ce désabonnement ne concerne pas les e-mails nécessaires à votre activité sur Clementplane
            (propositions de mission, réponses, affectations, modifications de mission et autres notifications transactionnelles).
          </p>
        </div>
      `;

      const { data: log, error: logError } = await serviceClient.from('email_logs').insert({
        recipient_email: recipient.email, recipient_user_id: recipient.user_id,
        email_type: 'feature_announcement', status: 'pending', requested_by_user_id: user.id,
        related_entity_type: 'feature_announcement', related_entity_id: announcementId,
      }).select('id').single();
      if (logError || !log?.id) throw new Error('EMAIL_LOG_FAILED');
      try {
        const response = await sendWithDeliveryGuard({ db: serviceClient, logId: log.id, stream: 'news',
          apiKey, enabled: Deno.env.get('EMAIL_DELIVERY_GUARDS_ENABLED') === 'true',
          senderEmail: Deno.env.get('EMAIL_NEWS_SENDER'),
          payload: { sender: { name: 'Clementplane', email: SENDER_EMAIL },
            replyTo: { name: 'Clementplane', email: SENDER_EMAIL },
            to: [{ email: recipient.email }], subject, htmlContent: html,
            textContent: `${subject}\n\n${message}\n\nSe désabonner : ${unsubscribeUrl}`,
            headers: { 'X-Mailin-custom': `formaplane_log_id:${log.id}` },
          },
        });
        const provider = await response.json().catch(() => ({}));
        if (response.ok) {
          sent += 1;
          const { error: saveError } = await serviceClient.from('email_logs').update({
            status: 'sent', provider_message_id: provider.messageId || null, sent_at: new Date().toISOString(),
          }).eq('id', log.id).eq('status', 'pending');
          if (saveError) warnings += 1;
        } else {
          failed += 1;
          await serviceClient.from('email_logs').update({ status: 'failed', failed_at: new Date().toISOString() }).eq('id', log.id).eq('status', 'pending');
        }
      } catch {
        // Never repeat a request whose provider acceptance is unknown.
        uncertain += 1;
        if (Deno.env.get('EMAIL_DELIVERY_GUARDS_ENABLED') !== 'true') await serviceClient.from('email_logs').update({ metadata: { delivery_outcome: 'uncertain' } }).eq('id', log.id);
      }
    }

    if (announcementId) {
      await serviceClient
        .from('feature_announcements')
        .update({
          sent_count: sent,
          failed_count: failed + uncertain,
          sent_at: new Date().toISOString(),
        })
        .eq('id', announcementId);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        sent,
        failed,
        uncertain,
        warnings,
        eligible: recipients.length,
      }),
      { headers: { ...cors, 'content-type': 'application/json' } },
    );
  } catch (error) {
    return new Response(
      JSON.stringify({ ok: false, error: String(error?.message || error) }),
      { status: 400, headers: { ...cors, 'content-type': 'application/json' } },
    );
  }
});
