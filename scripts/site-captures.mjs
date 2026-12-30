// Real current UI, entirely fictitious data. No production service is contacted.
// Requires the normal fake-environment build on :4173 and isolated recipe on :4219.
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fixture } from '../tests/e2e/support/activity-fixture.js';
import { preview } from 'vite';

const directory = 'public/landing/current';
await mkdir(directory, { recursive: true });
const servers = [];
for (const [port, outDir] of [[4173, 'dist'], [4219, process.env.CLEMENTPLANE_CAPTURE_RECIPE_DIR]]) {
  if (!outDir) throw new Error('Set CLEMENTPLANE_CAPTURE_RECIPE_DIR to the isolated recipe build.');
  servers.push(await preview({ configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port, strictPort: true } }));
}
const browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}), args: ['--no-sandbox'] });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({ contentType: 'text/css', body: '' });
    return route.abort();
  });
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date('2026-12-14T10:00:00Z'));
  await page.addInitScript(() => {
    localStorage.setItem('trainer_navigation_tour_v1:20000000-0000-4000-8000-000000000001', 'done');
    localStorage.setItem('clementplane_pwa_install_dismissed_at', String(Date.now()));
  });
  for (const [route, name, heading, width] of [
    ['/formateur/planning', 'agenda-desktop', 'Mon planning', 1440],
    ['/formateur/planning', 'agenda-mobile', 'Mon planning', 390],
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('http://127.0.0.1:4219' + route);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    if (await page.getByRole('button', { name: 'Passer', exact: true }).count()) await page.getByRole('button', { name: 'Passer', exact: true }).click();
    if (route === '/formateur/planning') {
      await expect(page.locator('.trainer-planning-summary__item').filter({ hasText: 'confirmées' }).locator('strong')).toHaveText('4');
      const summary = page.locator('.tn-actions button[aria-expanded="true"]');
      if (await summary.count()) await summary.click();
      if (width === 390) await page.getByRole('region', { name: 'Propositions en attente' }).getByRole('button').click();
      await page.getByRole('button', { name: width === 390 ? 'Liste' : 'Semaine', exact: true }).click();
      await expect(page.locator('.trainer-planning-mini').first()).toBeVisible();
    }
    await page.addStyleTag({ content: '.recipe-panel { display: none !important }' });
    await page.screenshot({ path: `${directory}/${name}.jpg`, type: 'jpeg', quality: 85 });
  }
  await page.close();
  const documents = await context.newPage();
  await documents.clock.setFixedTime(new Date('2026-12-14T10:00:00Z'));
  await fixture(documents);
  const agreementDigest = createHash('sha256').update(readFileSync('docs/sprints/v1.8.0/ANNEXE_DOSSIER_PROFESSIONNEL.md')).digest('hex');
  await documents.route('https://dossier.example.invalid/v1/overview', route => route.fulfill({ json: {
    agreement: { sha256: agreementDigest, accepted_at: '2026-12-01T10:00:00Z' },
    documents: [
      { id: 'demo-cv', version_id: 'v-cv', kind: 'cv', title: 'CV · Camille Démo', expiry_mode: 'none' },
      { id: 'demo-rc', version_id: 'v-rc', kind: 'rc', title: 'Attestation RC professionnelle · Démo', expiry_mode: 'dated', expiry: '2027-06-30' },
    ],
    shares: [], partners: [{ id: 'of-demo', name: 'Campus Horizon Démo' }], reminders: [],
  } }));
  await documents.goto('http://127.0.0.1:4173/formateur/dossier');
  await expect(documents.getByRole('heading', { name: 'CV · Camille Démo' })).toBeVisible();
  if (await documents.getByRole('button', { name: 'Passer', exact: true }).count()) await documents.getByRole('button', { name: 'Passer', exact: true }).click();
  await expect(documents.getByText('Le dépôt sera disponible après la publication des conditions du dossier.')).toHaveCount(0);
  await documents.screenshot({ path: `${directory}/documents-desktop.jpg`, type: 'jpeg', quality: 85 });
  await documents.close();
  const statistics = await context.newPage();
  await statistics.clock.setFixedTime(new Date('2026-12-14T10:00:00Z'));
  await fixture(statistics);
  const missions = Array.from({ length: 8 }, (_, i) => ({ id: `mission-${i}`, title: `Atelier Démo ${i + 1}`, formation: i % 2 ? 'Prévention incendie' : 'Formation SST', client_name: 'Campus Horizon Démo', status: 'confirmed', fee: 640, fee_unit: 'mission', dates: [{ date: `2026-12-${String(i + 1).padStart(2, '0')}` }] }));
  const reports = missions.slice(0, 6).map((m, i) => ({ id: `report-${i}`, personal_mission_id: m.id, report_mode: 'simple', sessions: [], formation_title: m.formation, reference_dates: m.dates.map(d => d.date), activity_date: m.dates[0].date, summary: { status: 'done', learner_count: 8, actual_days: 1, actual_hours: 7 }, partial_attendance: [], declared_fee: 640, tax_basis: 'HT', revision: 1 }));
  await statistics.route('https://example.supabase.co/rest/v1/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/trainer_personal_missions')) return route.fulfill({ json: missions });
    if (path.endsWith('/trainer_activity_reports')) return route.fulfill({ json: reports });
    if (path.endsWith('/trainer_activity_private')) return route.fulfill({ json: reports.map(r => ({ report_id: r.id, expense_items: [{ id: r.id + '-meal', category: 'meals', amount_cents: 1650, details: 'Déjeuner' }, { id: r.id + '-fuel', category: 'fuel', amount_cents: 2400, details: 'Déplacement' }] })) });
    return route.fallback();
  });
  await statistics.goto('http://127.0.0.1:4173/formateur/statistiques');
  await expect(statistics.getByRole('button', { name: 'Voir le détail : Chiffre d’affaires réalisé', exact: true })).toContainText('3 840,00');
  if (await statistics.getByRole('button', { name: 'Passer', exact: true }).count()) await statistics.getByRole('button', { name: 'Passer', exact: true }).click();
  await statistics.screenshot({ path: `${directory}/statistics-desktop.jpg`, type: 'jpeg', quality: 85 });
  await statistics.close();

  const organization = await context.newPage();
  await fixture(organization, 'organization', true);
  const trainers = ['Camille', 'Alex', 'Morgan', 'Sacha'].map((prenom, i) => ({ id: `trainer-demo-${i}`, prenom, nom: 'Démo', email: `${prenom.toLowerCase()}@example.invalid`, ville: ['Paris', 'Chelles', 'Créteil', 'Nanterre'][i], code_postal: ['75011', '77500', '94000', '92000'][i], competences: i % 2 ? ['EPI', 'Évacuation'] : ['SST', 'MAC SST'], materiel: [], statut: 'actif' }));
  await organization.route('https://example.supabase.co/rest/v1/organization_trainers*', route => route.fulfill({ json: trainers.map((trainer, i) => ({ id: `relation-demo-${i}`, trainer_id: trainer.id, statut: 'Standard', ville: trainer.ville, code_postal: trainer.code_postal, trainer })) }));
  await organization.goto('http://127.0.0.1:4173/listing');
  await expect(organization.getByRole('link', { name: 'Camille Démo', exact: true })).toBeVisible();
  await organization.screenshot({ path: `${directory}/organization-desktop.jpg`, type: 'jpeg', quality: 85 });
  await organization.close();

  const social = await context.newPage();
  await social.setViewportSize({ width: 1200, height: 630 });
  await social.goto('http://127.0.0.1:4173/');
  await social.setContent(`<html lang="fr"><body style="margin:0;background:#10213e;color:white;font-family:Arial,sans-serif"><div style="padding:64px 72px"><img src="http://127.0.0.1:4173/brand/clementplane-logo-light.svg" style="width:280px;height:auto"><p style="color:#a7c3ff;letter-spacing:2px;font-size:19px;margin:55px 0 22px">FORMATEURS INDÉPENDANTS & ORGANISMES</p><h1 style="font-size:64px;line-height:1.1;max-width:1000px;margin:0">Votre activité, organisée.<br>Vos collaborations,<br><span style="color:#b4d2ff">simplifiées.</span></h1><p style="font-size:24px;color:#dce7ff;margin:34px 0 0">Planning · Missions · Documents · Suivi d’activité</p></div></body></html>`);
  await social.locator('img').evaluate(img => img.decode());
  await social.screenshot({ path: `${directory}/partage-social.jpg`, type: 'jpeg', quality: 88 });
  await context.close();
  console.log('Six images generated from local fictitious data.');
} finally {
  await browser.close();
  for (const server of servers) await new Promise(resolve => server.httpServer.close(resolve));
}
