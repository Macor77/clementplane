const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
export function billingFixtureAllowed(flag, pageHost, apiUrl) {
  if (flag !== 'true' || !localHosts.has(pageHost)) return false;
  try { return localHosts.has(new URL(apiUrl).hostname); } catch { return false; }
}
// The two builds are mutually exclusive. These public values only select
// the transport. Every grant and every write is checked by PostgreSQL.
export function durablePilotAllowed(fixture, page, api, expectedPage, expectedApi) {
  if ((fixture && fixture !== 'false') || !page || !api || page !== expectedPage || api !== expectedApi) return false;
  try {
    const app = new URL(page), service = new URL(api);
    if (app.origin !== page || service.origin !== api || app.protocol !== 'https:' || service.protocol !== 'https:') return false;
    if (localHosts.has(app.hostname) || localHosts.has(service.hostname)) return page === api;
    return !app.port && !service.port && /^[a-z]{20}\.supabase\.co$/.test(service.hostname);
  } catch { return false; }
}
export const localFixture = billingFixtureAllowed(import.meta.env.VITE_BILLING_FIXTURE,
  globalThis.location?.hostname, import.meta.env.VITE_SUPABASE_URL);
export const durablePilot = durablePilotAllowed(import.meta.env.VITE_BILLING_FIXTURE,
  globalThis.location?.origin, import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_BILLING_PILOT_ORIGIN, import.meta.env.VITE_BILLING_PILOT_API);
export const billingEnabled = localFixture || durablePilot;
