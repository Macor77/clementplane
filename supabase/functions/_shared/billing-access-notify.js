import { sendWithDeliveryGuard } from './email-delivery-guard.js';
import { timingSafeEqual } from 'node:crypto';

const sender = { name: 'Clementplane', email: 'contact@clementplane.fr' };
const link = 'https://app.clementplane.fr/formateur/facturation';
const corrections = {
  address: 'Vérifie l’orthographe et les détails de ton adresse professionnelle, notamment la rue, le code postal et la ville.',
  siren: 'Vérifie que les neuf chiffres de ton SIREN correspondent à ton entreprise.',
  legal_name: 'Vérifie que la dénomination correspond au nom officiel de ton entreprise.',
};
const refusals = {
  authority: 'Nous n’avons pas pu vérifier que tu peux facturer au nom de cette entreprise.',
  duplicate: 'Nous n’avons pas pu confirmer le rattachement de ta demande à ton compte.',
  ineligible: 'Ta demande ne remplit pas les conditions de cette phase pilote.',
};

// Only fixed texts reach the provider. No request values, review notes, IDs or tokens.
function message({ outcome, reason_code: reason }) {
  if (outcome === 'review' && reason === null) return {
    subject: '[Équipe Clementplane] Un formateur demande l’accès à la facturation',
    lines: [
      'Cette demande nécessite une vérification par l’équipe Clementplane.',
      'Dans la liste privée des demandes en attente sur Supabase, vérifiez les coordonnées de l’entreprise et le droit du formateur à facturer en son nom.',
      'Vous pouvez ensuite ouvrir l’accès, demander une correction ou expliquer le motif du refus.',
    ],
  };
  if (outcome === 'approved' && reason === 'self_series') return {
    subject: 'Active ta facturation dans Clementplane',
    lines: [
      'Ton accès est validé. Tu peux maintenant configurer ta facturation en toute autonomie.',
      'Dans les paramètres, complète les informations de ton entreprise et tes conditions de paiement. Enregistre-les, puis ouvre « Préparer la numérotation ».',
      'Si tu as déjà facturé, indique le dernier numéro utilisé et sa date d’émission. Sinon, choisis « Première facture de mon entreprise ».',
      'Clementplane calcule le prochain numéro. Vérifie-le, puis confirme pour activer la facturation.',
      'Dès l’activation, utilise uniquement Clementplane pour les nouvelles factures et les avoirs de cette série.',
    ],
    action: 'Configurer ma facturation',
    target: link + '/parametres',
  };
  if (outcome === 'approved' && reason === null) return {
    subject: 'Ton espace de facturation Clementplane est ouvert',
    lines: [
      'Ton accès est validé. Dans la rubrique Factures, tu peux ajouter tes clients, définir tes conditions de paiement et enregistrer tes brouillons.',
      'En haut de la page, tu peux vérifier si l’émission est active pour ton entreprise.',
    ],
    action: 'Ouvrir mon espace de facturation',
  };
  if (outcome === 'correction' && Object.hasOwn(corrections, reason)) return {
    subject: 'Une correction est nécessaire pour accéder à la facturation',
    lines: [
      corrections[reason],
      'Dans ton espace formateur, ouvre Factures, corrige le champ indiqué puis sélectionne « Renvoyer ma demande ».',
      'Tu conserves la même demande et tu peux suivre son avancement dans Factures.',
    ],
    action: 'Corriger ma demande',
  };
  if (outcome === 'refused' && Object.hasOwn(refusals, reason)) return {
    subject: 'Ta demande d’accès à la facturation a été refusée',
    lines: [
      refusals[reason],
      'Tu peux consulter la décision dans Factures et demander un réexamen en répondant à ce message.',
    ],
    action: 'Consulter ma demande',
  };
  return null;
}

function prepare(job) {
  const { recipient } = job;
  if (typeof recipient !== 'string' || recipient.length > 254 ||
      !/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(recipient) ||
      (job.outcome === 'review' && recipient !== sender.email) ||
      (job.reason_code !== null && typeof job.reason_code !== 'string')) return null;
  const content = message(job);
  if (!content) return null;
  const { subject, lines, action, target = link } = content;
  const intro = [job.outcome === 'review' ? 'Bonjour à l’équipe Clementplane,' : 'Bonjour,', ...lines];
  const end = action ? ['Besoin d’aide ? Écris-nous à ' + sender.email + '.', 'L’équipe Clementplane'] : [];
  const paragraphs = items => items.map(line => '<p>' + line + '</p>').join('');
  const button = action
    ? `<p><a style="display:inline-block;background:#175bbc;color:white;padding:12px 18px;border-radius:8px;text-decoration:none" href="${target}">${action}</a></p>`
    : '';
  return {
    sender,
    ...(action ? { replyTo: sender } : {}),
    to: [{ email: recipient }],
    subject,
    textContent: [...intro, ...(action ? [action + ' · ' + target] : []), ...end].join('\n\n'),
    htmlContent: '<div lang="fr" style="max-width:580px;font:16px/1.5 Arial,sans-serif;color:#142e45">' +
      paragraphs(intro) + button + paragraphs(end) + '</div>',
  };
}

function authorized(secret, supplied) {
  if (!secret?.trim() || !supplied) return false;
  const encoder = new TextEncoder();
  const expected = encoder.encode(secret);
  const actual = encoder.encode(supplied);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

async function submit(payload, brevoKey, fetchImpl, delivery) {
  if (!payload) return 'failed';
  try {
    let response;
    if (delivery.enabled) {
      const { error } = await delivery.db.from('email_logs').upsert({
        id: delivery.logId, email_type: 'billing_access_notice', provider: 'brevo',
        recipient_email: payload.to[0].email, status: 'pending',
      }, { onConflict: 'id', ignoreDuplicates: true });
      if (error) return 'failed';
      response = await sendWithDeliveryGuard({
        ...delivery, stream: 'essential', payload, apiKey: brevoKey, fetchImpl,
      });
    } else {
      response = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { 'api-key': brevoKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
    });
    }
    if (response.status === 429) return 'retry';
    if (response.status >= 400 && response.status < 500) return 'failed';
    if (!response.ok) return 'uncertain';
    const body = await response.json();
    return typeof body?.messageId === 'string' && body.messageId.trim() ? 'sent' : 'uncertain';
  } catch {
    // The provider may already have accepted the request. Never resend blindly.
    return 'uncertain';
  }
}

// A cron tick only wakes the worker. All decisions and recipients come from SQL.
export function createAccessNotifier({ db, secret, brevoKey, fetchImpl = fetch, deliveryGuardsEnabled = false }) {
  async function notice(p_action, p_args) {
    const { data, error } = await db.rpc('trainer_billing_notice', { p_action, p_args })
      .abortSignal(AbortSignal.timeout(5000));
    if (error) throw Error();
    return data;
  }
  return async request => {
    const headers = { 'cache-control': 'private, no-store' };
    const fail = status => Response.json({ success: false }, { status, headers });
    if (request.method !== 'POST') return fail(405);
    if (!authorized(secret, request.headers.get('X-Calendar-Worker-Secret'))) return fail(401);
    if (!db || !brevoKey?.trim()) return fail(503);
    try {
      const start = Date.now();
      let processed = 0;
      while (processed < 5 && Date.now() - start < 15000) {
        const job = await notice('take', {});
        if (job === null) break;
        const { id, token } = job;
        if (!id || !token) throw Error();
        const result = await submit(prepare(job), brevoKey, fetchImpl, { db, logId: id, enabled: deliveryGuardsEnabled });
        if (await notice('finish', { id, token, result }) !== true) throw Error();
        processed++;
        if (result === 'retry') break;
      }
      return Response.json({ success: true, processed }, { headers });
    } catch {
      // A lost completion leaves the SQL lease to expire without a second send.
      return fail(500);
    }
  };
}
