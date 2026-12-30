import { fixture, id } from './activity-fixture.js';

export async function prepare(page, { dual = false, fail = false } = {}) {
  const api = await fixture(page, 'organization', true);
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('https://fonts.gstatic.com/**', r => r.abort());
  const today = new Date().toISOString().slice(0, 10);
  const mission = { id, intitule: 'Formation de démonstration', formation: 'SST de démonstration', client: 'Client fictif', statut: 'active', mission_dates: [{ date: today, heure_debut: '09:00', heure_fin: '17:00' }], mission_formateurs: [] };
  await page.route('https://example.supabase.co/rest/v1/missions?**', r => fail
    ? r.fulfill({ status: 503, json: { message: 'Planning temporairement indisponible' } })
    : r.fulfill({ json: new URL(r.request().url()).searchParams.has('id') ? mission : [mission] }));
  if (dual) {
    await page.route('https://example.supabase.co/rest/v1/trainers?**', r => r.fulfill({ json: { id: 'trainer-demo', prenom: 'Alex', nom: 'Démo' } }));
    await page.addInitScript(() => sessionStorage.setItem('timeforma_active_space', 'trainer'));
  }
  return api;
}

