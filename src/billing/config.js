const localHosts = new Set(['localhost', '127.0.0.1', '[::1]']);
export function billingFixtureAllowed(flag, pageHost, apiUrl) {
  if (flag !== 'true' || !localHosts.has(pageHost)) return false;
  try { return localHosts.has(new URL(apiUrl).hostname); } catch { return false; }
}
export const billingEnabled = billingFixtureAllowed(import.meta.env.VITE_BILLING_FIXTURE,
  globalThis.location?.hostname, import.meta.env.VITE_SUPABASE_URL);
