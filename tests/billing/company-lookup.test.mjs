import test from 'node:test';
import assert from 'node:assert/strict';
import { createCompanyLookup } from '../../supabase/functions/_shared/billing-company.js';

const origin = 'https://pilot.example.invalid';
const account_id = '00000000-0000-4000-8000-000000000001';
const trainer_id = '00000000-0000-4000-8000-000000000002';
const ticket = '00000000-0000-4000-8000-000000000003';
const lookup_id = '00000000-0000-4000-8000-000000000004';
const body = { account_id, trainer_id, siren: '000000018' };
const office = {
  est_siege: true, etat_administratif: 'A', statut_diffusion_etablissement: 'O',
  adresse: '1 RUE DU TEST 75001 PARIS', siret: '00000001800010', activite_principale: '02.10A',
};
const company = {
  siren: body.siren, nom_raison_sociale: 'ENTREPRISE FICTIVE', nom_complet: 'NOM COMMERCIAL',
  etat_administratif: 'A', statut_diffusion: 'O', nature_juridique: '5710',
  activite_principale: '85.59A', siege: office, dirigeants: [{ nom: 'PRIVATE' }],
};
const active = {
  status: 'active', legal_name: company.nom_raison_sociale, address: office.adresse,
  siret: office.siret, ape: '85.59A', legal_category: '5710',
};
const blank = status => ({ status, legal_name: '', address: '', siret: '', ape: '', legal_category: '' });
const record = (data = company) => Response.json({ total_results: 1, results: [data] });
const request = (data = body, headers = {}, method = 'POST') => new Request(origin + '/functions/v1/billing-company', {
  method, headers: { origin, authorization: 'Bearer test-user', 'content-type': 'application/json', ...headers },
  body: method === 'POST' ? JSON.stringify(data) : undefined,
});

function fixture(options = {}) {
  const events = [];
  const run = createCompanyLookup({
    origin, serviceKey: 'test-server',
    clientFor(signal) {
      assert.ok(signal instanceof AbortSignal);
      return {
        auth: { getUser: async token => {
          events.push(['auth', token]);
          return options.auth ?? { data: { user: { id: account_id } } };
        } },
        rpc(name, { p_action, p_args }) {
          return { abortSignal: async bounded => {
            events.push([p_action, name, p_args]);
            assert.equal(bounded, signal);
            if (p_action === 'begin') return options.begin ?? { data: { ticket } };
            return options.finish ?? { data: { ...p_args, lookup_id, internal: 'PRIVATE' } };
          } };
        },
      };
    },
    fetchImpl: async (url, init) => {
      events.push(['fetch', url, init]);
      return options.provider ? options.provider() : record();
    },
    ...options.config,
  });
  return { run, events };
}

async function denied(r, status) {
  assert.equal(r.status, status);
  assert.equal(r.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await r.json(), { error: 'BILLING_LOOKUP_UNCONFIRMED' });
}

async function checked(provider, expected) {
  const { run, events } = fixture({ provider });
  const result = await run(request());
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('access-control-allow-origin'), origin);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await result.json(), { ...expected, siren: body.siren, lookup_id });
  assert.deepEqual(events.map(([action]) => action), ['auth', 'begin', 'fetch', 'finish']);
  assert.deepEqual(events[0], ['auth', 'test-user']);
  assert.deepEqual(events[1], ['begin', 'trainer_billing_lookup', body]);
  assert.deepEqual(events[3], ['finish', 'trainer_billing_lookup', { ...body, ticket, ...expected }]);
  return events[2];
}

test('Exact origin, bearer, schema and valid SIREN before any call', async () => {
  const { run, events } = fixture();
  for (const [req, status] of [
    [request(body, { origin: origin + '.invalid' }), 403],
    [request(body, {}, 'GET'), 405],
    [request(body, { authorization: 'Bearer test-server' }), 401],
    [request(body, { authorization: 'Basic token' }), 401],
    [request(body, { 'content-type': 'text/plain' }), 400],
    [request({ ...body, account_id: 1 }), 400],
    [request({ ...body, trainer_id: '' }), 400],
    [request({ ...body, status: 'active' }), 400],
    [request({ ...body, siren: '000000000' }), 400],
    [request({ ...body, siren: '000000019' }), 400],
    [request({ ...body, siren: '000000018&extra' }), 400],
    [request({ ...body, siren: '0'.repeat(1000) }), 400],
  ]) await denied(await run(req), status);
  const preflight = await run(request(body, {}, 'OPTIONS'));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.deepEqual(events, []);
  for (const value of ['', 'null', 'http://example.invalid', origin + '/']) {
    await denied(await fixture({ config: { origin: value } }).run(request()), 403);
  }
});

test('User verification, ticket and throttle precede registry contact', async () => {
  for (const [options, status] of [
    [{ auth: { error: { message: 'PRIVATE' } } }, 401],
    [{ auth: { data: { user: { id: trainer_id } } } }, 403],
    [{ auth: { data: { user: { id: account_id, is_anonymous: true } } } }, 401],
    [{ begin: { error: { message: 'PRIVATE' } } }, 503],
    [{ begin: { data: null } }, 429],
    [{ begin: { data: { ticket: 'invalid' } } }, 429],
  ]) {
    const { run, events } = fixture(options);
    await denied(await run(request()), status);
    assert.deepEqual(events.map(([name]) => name), options.auth ? ['auth'] : ['auth', 'begin']);
  }
});

test('Only public head office fields, no forwarded token or personal data', async () => {
  const [, url, init] = await checked(() => record(), active);
  assert.equal(url, 'https://recherche-entreprises.api.gouv.fr/search?q=000000018');
  assert.equal(init.redirect, 'error');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.cache, 'no-store');
  assert.ok(init.signal instanceof AbortSignal);
  assert.deepEqual(Object.keys(init.headers).sort(), ['Accept', 'User-Agent']);
  assert.match(init.headers['User-Agent'], /^Clementplane/);
  assert.equal(init.body, undefined);
  await checked(() => record({ ...company, nom_raison_sociale: null, nature_juridique: null }),
    { ...active, legal_name: company.nom_complet, legal_category: '' });
});

test('Only cessation of the legal unit gives closed. Other inconclusive cases stay manual', async () => {
  await checked(() => record({ ...company, etat_administratif: 'C', siege: null }), blank('closed'));
  await checked(() => Response.json({ total_results: 0, results: [] }), blank('manual'));
  await checked(() => Response.json({ total_results: 2, results: [company, company] }), blank('manual'));
  for (const patch of [
    { siren: '000000026', etat_administratif: 'C' }, { etat_administratif: 'F' },
    { statut_diffusion: 'P' }, { statut_diffusion: 'N' }, { statut_diffusion: undefined },
    { nom_raison_sociale: '[PROTÉGÉ]' }, { nom_raison_sociale: 'X'.repeat(251) },
    { siren_conserve: '000000026' }, { activite_principale: 'invalid' }, { siege: null },
    ...[{ est_siege: false }, { etat_administratif: 'F' }, { statut_diffusion_etablissement: 'P' },
      { siret: '00000002600013' }, { siret: '00000001800011' }, { adresse: '[ND]' }, { adresse: 'A\nB' },
    ].map(fields => ({ siege: { ...office, ...fields } })),
  ]) await checked(() => record({ ...company, ...patch }), blank('manual'));
});

test('Bounded outages and rate limiting keep manual review available, no automatic retry', async () => {
  for (const provider of [
    () => { throw new DOMException('timeout', 'TimeoutError'); },
    () => new Response('unavailable', { status: 503 }),
    () => new Response('invalid', { headers: { 'content-type': 'application/json' } }),
    () => Response.json({ results: [] }),
    () => Response.json({ total_results: 1, results: [company] }, { headers: { 'content-length': '1200000' } }),
  ]) await checked(provider, blank('unavailable'));
  const { run, events } = fixture({ provider: () => new Response(null, { status: 429, headers: { 'Retry-After': '60' } }) });
  for (let i = 0; i < 2; i++) assert.equal((await (await run(request())).json()).status, 'unavailable');
  assert.equal(events.filter(([name]) => name === 'fetch').length, 1);
});

test('Mismatched or superseded results are not exposed', async () => {
  for (const data of [null, { lookup_id }, { ...active, lookup_id, siren: '000000026' },
    { ...active, lookup_id, siren: body.siren, address: 'PRIVATE' }]) {
    const { run } = fixture({ finish: { data } });
    await denied(await run(request()), 409);
  }
  await denied(await fixture({ finish: { error: 'PRIVATE' } }).run(request()), 503);
});

test('Cancellation while reading a partial form releases the stream before authentication', async () => {
  const { run, events } = fixture();
  const controller = new AbortController();
  let cancelled = false;
  const form = request();
  const response = run(new Request(form.url, {
    method: 'POST', headers: form.headers, signal: controller.signal, duplex: 'half',
    body: new ReadableStream({ cancel() { cancelled = true; } }),
  }));
  controller.abort();
  await denied(await response, 400);
  assert.equal(cancelled, true);
  assert.deepEqual(events, []);
});
