const orgA = '30000000-0000-4000-8000-000000000001';
const orgB = '30000000-0000-4000-8000-000000000002';
const otherOrg = '30000000-0000-4000-8000-000000000099';
const trainers = [
  { id: '10000000-0000-4000-8000-000000000001', prenom: 'Camille', nom: 'Martin' },
  { id: '10000000-0000-4000-8000-000000000002', prenom: 'Lou', nom: 'Martin' },
].map((trainer, index) => ({
  ...trainer, user_id: '20000000-0000-4000-8000-00000000000' + (index + 2),
  competences: [], materiel: [], ville: 'Paris',
}));

export const sharedIdentifiers = { orgA, orgB, otherOrg, camille: trainers[0].id, lou: trainers[1].id };
export function profileFromMail(org = orgB) {
  return `/formateur/view/${trainers[0].id}?org=${org}&space=organization`;
}

export async function organizationsFixture(page, { signedIn = true, role = 'owner', inboxFormat = 'current' } = {}) {
  const calls = [];
  const profileReads = [];
  const user = { id: '20000000-0000-4000-8000-000000000001', email: 'of@example.invalid', aud: 'authenticated', role: 'authenticated' };
  const exp = Math.floor(Date.now() / 1000) + 36000;
  const token = [
    Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
    Buffer.from(JSON.stringify({ sub: user.id, exp, role: 'authenticated' })).toString('base64url'),
    'fixture',
  ].join('.');
  const session = { access_token: token, token_type: 'bearer', refresh_token: 'fixture', expires_in: 36000, expires_at: exp, user };
  const memberships = [orgA, orgB].map((id, i) => ({
    id: 'membership-' + i, role, status: 'active', organization: { id, name: 'OF fictif ' + (i ? 'B' : 'A'), status: 'active' },
  }));
  function doc(id, title) {
    return { id, version_id: id + '-version', title, expiry_mode: 'none' };
  }
  const certificate = doc('cert', 'Attestation SST de Camille');
  const shares = [
    { id: 'ancien-of', org: orgA, trainerIndex: 0, documents: [doc('old', 'Pièce réservée à OF A')] },
    { id: 'principal', org: orgB, trainerIndex: 0, documents: [certificate] },
    { id: 'complement', org: orgB, trainerIndex: 0, documents: [certificate, doc('habilitation', 'Habilitation de Camille')] },
    { id: 'autre-formateur', org: orgB, trainerIndex: 1, documents: [doc('cv', 'CV de Lou')] },
  ];
  const revoked = new Set();
  await page.addInitScript(({ session, signedIn }) => {
    if (signedIn && !localStorage.getItem('sb-example-auth-token')) localStorage.setItem('sb-example-auth-token', JSON.stringify(session));
    localStorage.setItem('clementplane_pwa_install_dismissed_at', String(Date.now()));
  }, { session, signedIn });
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('https://fonts.gstatic.com/**', route => route.abort());
  await page.route('https://example.supabase.co/**', async route => {
    const url = new URL(route.request().url());
    const name = url.pathname.split('/').pop();
    const eq = key => url.searchParams.get(key)?.replace(/^eq\./, '');
    let data = [];
    if (name === 'token') data = session;
    if (name === 'user') data = user;
    if (name === 'profiles') data = { id: user.id, first_name: 'Alix', last_name: 'Démo' };
    if (name === 'organization_members') data = memberships;
    if (name === 'is_platform_admin') data = false;
    if (name === 'trainers') data = trainers.find(t => t.id === eq('id')) ?? null;
    if (name === 'organization_trainers') {
      const org = eq('organization_id');
      const rows = trainers.map(t => ({
        id: 'relation-' + t.id, organization_id: org, trainer_id: t.id, statut: 'Standard',
        notes: org === orgB ? 'Note privée OF B' : 'Note privée OF A', trainer: t,
      }));
      if (eq('trainer_id')) profileReads.push(org);
      data = eq('trainer_id') ? rows.find(r => r.trainer_id === eq('trainer_id')) ?? null : rows;
    }
    return route.fulfill({ json: data });
  });
  await page.route('https://dossier.example.invalid/v1/**', async route => {
    const action = new URL(route.request().url()).pathname.split('/').pop();
    const body = route.request().postDataJSON();
    calls.push({ action, ...body });
    if (!memberships.some(m => m.organization.id === body.org && ['owner', 'admin', 'manager'].includes(m.role))) return route.fulfill({ status: 403, json: { detail: 'Accès indisponible.' } });
    const accessible = shares.filter(share => share.org === body.org && !revoked.has(share.id));
    if (action === 'inbox') {
      const filterByTrainer = inboxFormat === 'current' && body.trainer_id;
      const rows = accessible
        .filter(s => !filterByTrainer || trainers[s.trainerIndex].id === body.trainer_id)
        .map(s => {
          const { id, prenom, nom } = trainers[s.trainerIndex];
          const row = { id: s.id, trainer: prenom + ' ' + nom, count: s.documents.length, ends: null };
          if (inboxFormat !== 'legacy') row.trainer_id = id;
          if (filterByTrainer) row.documents = s.documents;
          return row;
        });
      return route.fulfill({ json: rows });
    }
    const selected = accessible.find(s => s.id === body.share);
    if (action === 'contents' && selected) return route.fulfill({ json: selected.documents });
    if (action === 'file' && selected?.documents.some(d => d.id === body.doc && d.version_id === body.version)) {
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGNkYGhggAEmBiSAmwMAGYQAiDr6p20AAAAASUVORK5CYII=', 'base64');
      return route.fulfill({ contentType: 'image/png', body: png });
    }
    return route.fulfill({ status: 404, json: { detail: 'Ce partage est indisponible.' } });
  });
  return { calls, profileReads, revokeCamille: () => { revoked.add('principal'); revoked.add('complement'); } };
}
