// The directory can establish facts about an enterprise, never the caller's
// authority over it. Only the server can bind these facts to a pending request.
const uuid = value => typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
const empty = status => ({ status, legal_name: '', address: '', siret: '', ape: '', legal_category: '' });
const directory = 'https://recherche-entreprises.api.gouv.fr/search?q=';

function validNumber(value, length) {
  if (typeof value !== 'string' || value.length !== length || !/^\d+$/.test(value) || /^0+$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const n = Number(value[i]) * ((length - i) % 2 ? 1 : 2);
    sum += n > 9 ? n - 9 : n;
  }
  return sum % 10 === 0;
}

async function readJson(message, limit, signal) {
  signal.throwIfAborted();
  if (!message.body || Number(message.headers.get('content-length')) > limit ||
      message.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw Error();
  const reader = message.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let raw = '', size = 0;
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) return JSON.parse(raw + decoder.decode());
      size += value.byteLength;
      if (size > limit) { cancel(); throw Error(); }
      raw += decoder.decode(value, { stream: true });
    }
  } finally { signal.removeEventListener('abort', cancel); }
}

function publicText(value, max) {
  if (typeof value !== 'string' || value.length > max || /\p{Cc}|\[PROT[ÉE]G[ÉE]\]|\[ND\]|NON DIFFUS|NOM INCONNU/iu.test(value)) return '';
  return value.trim();
}

// See https://recherche-entreprises.api.gouv.fr/openapi.json. A nine-digit q
// is a direct search. Only the exact unit and its own public head office count.
function project(payload, siren) {
  if (!Array.isArray(payload?.results) || !Number.isInteger(payload.total_results)) return empty('unavailable');
  const [unit] = payload.results;
  if (payload.total_results !== 1 || payload.results.length !== 1 || unit?.siren !== siren ||
      unit.statut_diffusion !== 'O' || (unit.siren_conserve != null && unit.siren_conserve !== siren))
    return empty('manual');
  if (unit.etat_administratif === 'C') return empty('closed');
  const office = unit.siege;
  if (unit.etat_administratif !== 'A' || office?.etat_administratif !== 'A' || office.est_siege !== true ||
      office.statut_diffusion_etablissement !== 'O' || !validNumber(office.siret, 14) ||
      !office.siret.startsWith(siren)) return empty('manual');
  const legal_name = publicText(unit.nom_raison_sociale || unit.nom_complet, 250);
  const address = publicText(office.adresse, 500);
  const ape = unit.activite_principale;
  const category = unit.nature_juridique;
  if (!legal_name || !address || typeof ape !== 'string' || !/^\d{2}\.\d{2}[A-Z]$/.test(ape)) return empty('manual');
  return {
    status: 'active', legal_name, address, siret: office.siret, ape,
    legal_category: typeof category === 'string' && /^\d{4}$/.test(category) ? category : '',
  };
}

function retryTime(value) {
  if (value && /^\d+$/.test(value)) return Date.now() + Number(value) * 1000;
  const date = Date.parse(value);
  return date > Date.now() ? date : Date.now() + 60000;
}

export function createCompanyLookup({ origin, serviceKey, clientFor, fetchImpl = fetch }) {
  // Avoid retrying a throttled registry within this isolate. The database
  // separately limits requests across workers before issuing a lookup ticket.
  let retryAfter = 0;
  async function search(siren, signal) {
    if (Date.now() < retryAfter) return empty('unavailable');
    try {
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
      const response = await fetchImpl(directory + siren, {
        method: 'GET', redirect: 'error', cache: 'no-store', credentials: 'omit',
        headers: { Accept: 'application/json', 'User-Agent': 'Clementplane/1.0 (facturation; contact@clementplane.fr)' },
        signal: timeout,
      });
      if (response.status === 429) retryAfter = retryTime(response.headers.get('retry-after'));
      if (response.status !== 200 || response.redirected || response.headers.has('content-range')) return empty('unavailable');
      return project(await readJson(response, 1048576, timeout), siren);
    } catch { return empty('unavailable'); }
  }

  return async request => {
    const headers = new Headers({ 'cache-control': 'private, no-store', vary: 'Origin' });
    const fail = status => Response.json({ error: 'BILLING_LOOKUP_UNCONFIRMED' }, { headers, status });
    try {
      if (!origin?.startsWith('https://') || new URL(origin).origin !== origin ||
          request.headers.get('origin') !== origin) return fail(403);
    } catch { return fail(403); }
    headers.set('access-control-allow-origin', origin);
    if (request.method === 'OPTIONS') {
      headers.set('access-control-allow-methods', 'POST, OPTIONS');
      headers.set('access-control-allow-headers', 'authorization, apikey, content-type, x-client-info, x-supabase-api-version');
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'POST') return fail(405);
    if (!serviceKey) return fail(503);
    const auth = request.headers.get('authorization');
    if (!/^Bearer [\w.-]+$/i.test(auth) || auth.slice(7) === serviceKey) return fail(401);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8500)]);
    try {
      const input = await readJson(request, 320, signal).catch(() => null);
      if (!input || Object.keys(input).length !== 3 || !uuid(input.account_id) ||
          !uuid(input.trainer_id) || !validNumber(input.siren, 9)) return fail(400);
      signal.throwIfAborted();
      const db = clientFor(signal);
      const { data, error } = await db.auth.getUser(auth.slice(7));
      if (error || !data?.user || data.user.is_anonymous) return fail(401);
      if (data.user.id !== input.account_id) return fail(403);
      async function rpc(p_action, p_args) {
        signal.throwIfAborted();
        const result = await db.rpc('trainer_billing_lookup', { p_action, p_args }).abortSignal(signal);
        if (result.error) throw Error();
        return result.data;
      }
      const gate = await rpc('begin', input);
      if (!uuid(gate?.ticket)) return fail(429);
      signal.throwIfAborted();
      const found = await search(input.siren, signal);
      const saved = await rpc('finish', { ...input, ticket: gate.ticket, ...found });
      if (!uuid(saved?.lookup_id) || saved.siren !== input.siren ||
          !Object.keys(found).every(key => found[key] === saved[key])) return fail(409);
      return Response.json({ siren: input.siren, lookup_id: saved.lookup_id, ...found }, { headers });
    } catch { return fail(503); }
  };
}
