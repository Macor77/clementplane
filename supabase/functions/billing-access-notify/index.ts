import { createClient } from 'npm:@supabase/supabase-js@2.75.0';
import { createAccessNotifier } from '../_shared/billing-access-notify.js';

const url = Deno.env.get('SUPABASE_URL');
const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const db = url && key ? createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
}) : null;

Deno.serve(createAccessNotifier({
  db,
  deliveryGuardsEnabled: Deno.env.get('EMAIL_DELIVERY_GUARDS_ENABLED') === 'true',
  secret: Deno.env.get('CALENDAR_WORKER_SECRET'),
  brevoKey: Deno.env.get('BREVO_API_KEY'),
}));
