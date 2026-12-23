import { createFinalizer } from './handler.mjs'

Deno.serve(createFinalizer({
  origin: Deno.env.get('BILLING_PILOT_ORIGIN'),
  url: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
}))
