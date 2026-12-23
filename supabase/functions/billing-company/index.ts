import { createClient } from 'npm:@supabase/supabase-js@2.75.0';
import { createCompanyLookup } from '../_shared/billing-company.js';

const url = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

Deno.serve(createCompanyLookup({
  origin: Deno.env.get('BILLING_PILOT_ORIGIN'),
  serviceKey,
  clientFor(signal: AbortSignal) {
    if (!url || !serviceKey || !url.startsWith('https://') || new URL(url).origin !== url) throw Error();
    // Bound auth.getUser as well as PostgREST calls. Never forward a user token
    // to the registry or a service credential outside this Supabase project.
    return createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, redirect: 'error', signal }) },
    });
  },
}));
