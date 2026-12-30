import { supabase } from '../lib/supabaseClient';

export const deliveryStreams = {
  essential: 'Notifications essentielles',
  billing: 'Factures',
  billing_reminders: 'Relances de factures',
  news: 'Nouveautés',
};

const errors = {
  admin_required: 'Cet accès est réservé à l’administration.',
  invalid_delivery_policy: 'Vérifie les plafonds et le flux sélectionné.',
  delivery_policy_conflict: 'Ces réglages ont changé dans une autre session. Actualise avant de réessayer.',
};
function unwrap({ data, error }) {
  if (error) throw new Error(errors[error.message] || 'La surveillance des e-mails est indisponible. Réessaie après actualisation.');
  return data;
}

export async function getEmailDeliveryOverview() {
  const data = unwrap(await supabase.rpc('admin_email_delivery_overview'));
  if (!data || !Array.isArray(data.streams) || !Array.isArray(data.recent_events) || !Array.isArray(data.alerts)) {
    throw new Error('Les informations reçues sont incomplètes. Actualise avant toute modification.');
  }
  const known = data.streams.filter(row => Object.hasOwn(deliveryStreams, row.stream));
  if (known.length !== 4 || new Set(known.map(row => row.stream)).size !== 4
    || known.some(row => typeof row.paused !== 'boolean' || !Number.isInteger(row.hourly_limit) || row.hourly_limit < 1
      || !Number.isInteger(row.daily_limit) || row.daily_limit < row.hourly_limit || row.daily_limit > 1000000
      || typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at)))) {
    throw new Error('Les informations reçues sont incomplètes. Actualise avant toute modification.');
  }
  return { ...data, streams: known };
}

export async function setEmailDeliveryControl({ stream, paused, hourlyLimit, dailyLimit, updatedAt }) {
  if (!Object.hasOwn(deliveryStreams, stream) || typeof paused !== 'boolean'
    || typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))
    || (stream === 'essential' && paused)
    || !Number.isInteger(hourlyLimit) || hourlyLimit < 1 || hourlyLimit > 1000000
    || !Number.isInteger(dailyLimit) || dailyLimit < hourlyLimit || dailyLimit > 1000000) {
    throw new Error('Vérifie les plafonds. Les notifications essentielles ne peuvent pas être suspendues ici.');
  }
  const result = unwrap(await supabase.rpc('admin_set_email_delivery_control', {
    p_stream: stream,
    p_paused: paused,
    p_hourly_limit: hourlyLimit,
    p_daily_limit: dailyLimit,
    p_expected_updated_at: updatedAt,
  }));
  if (!result || result.stream !== stream || result.paused !== paused || result.hourly_limit !== hourlyLimit || result.daily_limit !== dailyLimit || !result.updated_at) {
    throw new Error('La confirmation reçue est incomplète. Actualise les réglages avant une nouvelle tentative.');
  }
  return result;
}
