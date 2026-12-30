// Real current UI, entirely fictitious data. No production service is contacted.
// Requires the normal app build with fictitious API configuration. The UI is not substituted.
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fixture } from '../tests/e2e/support/activity-fixture.js';
import { preview } from 'vite';

const directory = 'public/landing/current';
await mkdir(directory, { recursive: true });
const servers = [];
for (const [port, outDir] of [[4173, 'dist']]) {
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
  await fixture(page);
  await page.addInitScript(() => {
    localStorage.setItem('trainer_navigation_tour_v1:20000000-0000-0000-0000-000000000001', 'done');
  });
  const appointments = [
    [1, 'Formation SST', 'affecte'], [3, 'Prévention incendie', 'affecte'],
    [7, 'Formation SST', 'affecte'], [10, 'Évacuation', 'affecte'],
    [15, 'MAC SST', 'affecte'], [17, 'Prévention incendie', 'accepte'],
    [21, 'Formation SST', 'proposition_envoyee'], [22, 'Formation SST', 'proposition_envoyee'],
  ].map(([day, title, status], i) => ({
    mission_formateur_id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    mission_id: `30000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    mission_title: title, formation: title, status,
    organization_id: '40000000-0000-4000-8000-000000000001',
    organization_name: 'Campus Horizon Démo', client: 'Entreprise Démo',
    expires_at: '2027-01-30T12:00:00Z', location: 'Centre de formation Démo', city: 'Paris',
    dates: [{ date: `2026-12-${String(day).padStart(2, '0')}`, heure_debut: '09:00', heure_fin: '17:00' }],
  }));
  await page.route('https://example.supabase.co/rest/v1/rpc/get_my_mission_proposals*', route => route.fulfill({ json: appointments }));
  await page.route('https://example.supabase.co/rest/v1/trainer_personal_missions*', route => route.fulfill({ json: [] }));
  await page.route('https://example.supabase.co/rest/v1/rpc/get_my_trainer_availability*', route => route.fulfill({ json: [2, 4, 8, 9, 11, 14, 16, 18, 23].map(day => ({ day: `2026-12-${String(day).padStart(2, '0')}`, status: 'dispo' })) }));
  for (const [name, width] of [['agenda-desktop', 1440]]) {
    await page.setViewportSize({ width, height: width === 390 ? 900 : 1060 });
    await page.goto('http://127.0.0.1:4173/formateur/planning');
    await expect(page.getByRole('heading', { name: 'Mon planning', exact: true })).toBeVisible();
    if (await page.getByRole('button', { name: 'Passer', exact: true }).count()) await page.getByRole('button', { name: 'Passer', exact: true }).click();
    await expect(page.locator('.trainer-planning-summary__item').filter({ hasText: 'confirmées' }).locator('strong')).toHaveText('5');
    const summary = page.locator('.tn-actions button[aria-expanded="true"]');
    if (await summary.count()) await summary.click();
    const banner = page.getByRole('region', { name: 'Propositions en attente' });
    if (await banner.count()) await banner.getByRole('button').click();
    const view = width === 390 ? 'list' : 'month';
    const switcher = page.getByRole('button', { name: width === 390 ? 'Liste' : 'Mois', exact: true });
    await switcher.click();
    await expect(switcher).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(`.trainer-calendar-grid--${view} .trainer-planning-mini`).first()).toBeVisible();
    await expect(page.locator('.trainer-calendar-grid')).toHaveClass(new RegExp(`trainer-calendar-grid--${view}`));
    await page.screenshot({ path: `${directory}/${name}.jpg`, type: 'jpeg', quality: 94, animations: 'disabled' });
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('http://127.0.0.1:4173/formateur/propositions');
  await expect(page.getByRole('heading', { name: 'Propositions reçues', exact: true })).toBeVisible();
  if (await page.getByRole('button', { name: 'Passer', exact: true }).count()) await page.getByRole('button', { name: 'Passer', exact: true }).click();
  await expect(page.locator('.trainer-proposal-card').first()).toBeVisible();
  const proposalsSummary = page.locator('.tn-actions button[aria-expanded="true"]');
  if (await proposalsSummary.count()) await proposalsSummary.click();
  await page.screenshot({ path: `${directory}/proposals-mobile.jpg`, type: 'jpeg', quality: 94, animations: 'disabled' });
  await page.close();
  await context.close();
  const secondContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fr-FR', serviceWorkers: 'block' });
  await secondContext.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({ contentType: 'text/css', body: '' });
    return route.abort();
  });
  const documents = await secondContext.newPage();
  await documents.clock.setFixedTime(new Date('2026-12-14T10:00:00Z'));
  await fixture(documents);
  const agreementDigest = createHash('sha256').update(readFileSync('docs/sprints/v1.8.0/ANNEXE_DOSSIER_PROFESSIONNEL.md')).digest('hex');
  const demoDocuments = [
    { id: 'demo-cv', version_id: 'v-cv', kind: 'cv', title: 'CV · Camille Démo', expiry_mode: 'none' },
    { id: 'demo-rc', version_id: 'v-rc', kind: 'rc', title: 'Attestation RC professionnelle · Démo', expiry_mode: 'dated', expiry: '2027-06-30' },
  ];
  await documents.route('https://dossier.example.invalid/v1/overview', route => route.fulfill({ json: {
    agreement: { sha256: agreementDigest, accepted_at: '2026-12-01T10:00:00Z' },
    documents: demoDocuments,
    shares: [], partners: [{ id: 'of-demo', name: 'Campus Horizon Démo' }], reminders: [],
  } }));
  await documents.goto('http://127.0.0.1:4173/formateur/dossier');
  await expect(documents.getByRole('heading', { name: 'CV · Camille Démo' })).toBeVisible();
  if (await documents.getByRole('button', { name: 'Passer', exact: true }).count()) await documents.getByRole('button', { name: 'Passer', exact: true }).click();
  await expect(documents.getByText('Le dépôt sera disponible après la publication des conditions du dossier.')).toHaveCount(0);
  await documents.screenshot({ path: `${directory}/documents-desktop.jpg`, type: 'jpeg', quality: 85 });
  demoDocuments.push({ id: 'demo-nda', version_id: 'v-nda', kind: 'nda', title: 'Déclaration d’activité · Démo', expiry_mode: 'none' });
  await documents.setViewportSize({ width: 390, height: 900 });
  await documents.reload();
  await expect(documents.getByRole('heading', { name: 'Déclaration d’activité · Démo' })).toBeVisible();
  const documentsSummary = documents.locator('.tn-actions button[aria-expanded="true"]');
  if (await documentsSummary.count()) await documentsSummary.click();
  await expect(documents.getByRole('heading', { name: 'CV · Camille Démo' })).toBeVisible();
  await documents.getByRole('heading', { name: 'Mes documents', exact: true }).evaluate(heading => window.scrollBy(0, heading.getBoundingClientRect().top - 24));
  await documents.screenshot({ path: `${directory}/documents-mobile.jpg`, type: 'jpeg', quality: 94, animations: 'disabled' });
  await documents.close();
  const statistics = await secondContext.newPage();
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
  await statistics.setViewportSize({ width: 390, height: 900 });
  await expect(statistics.getByRole('button', { name: 'Voir le détail : Chiffre d’affaires réalisé', exact: true })).toBeVisible();
  const statisticsSummary = statistics.locator('.tn-actions button[aria-expanded="true"]');
  if (await statisticsSummary.count()) await statisticsSummary.click();
  await statistics.screenshot({ path: `${directory}/statistics-mobile.jpg`, type: 'jpeg', quality: 94, animations: 'disabled' });
  await statistics.close();

  const organization = await secondContext.newPage();
  await fixture(organization, 'organization', true);
  const trainers = ['Camille', 'Alex', 'Morgan', 'Sacha'].map((prenom, i) => ({ id: `trainer-demo-${i}`, prenom, nom: 'Démo', email: `${prenom.toLowerCase()}@example.invalid`, ville: ['Paris', 'Chelles', 'Créteil', 'Nanterre'][i], code_postal: ['75011', '77500', '94000', '92000'][i], competences: i % 2 ? ['EPI', 'Évacuation'] : ['SST', 'MAC SST'], materiel: [], statut: 'actif' }));
  await organization.route('https://example.supabase.co/rest/v1/organization_trainers*', route => route.fulfill({ json: trainers.map((trainer, i) => ({ id: `relation-demo-${i}`, trainer_id: trainer.id, statut: 'Standard', ville: trainer.ville, code_postal: trainer.code_postal, trainer })) }));
  await organization.goto('http://127.0.0.1:4173/listing');
  await expect(organization.getByRole('link', { name: 'Camille Démo', exact: true })).toBeVisible();
  await organization.screenshot({ path: `${directory}/organization-desktop.jpg`, type: 'jpeg', quality: 85 });
  await organization.close();

  const social = await secondContext.newPage();
  await social.setViewportSize({ width: 1200, height: 630 });
  await social.goto('http://127.0.0.1:4173/');
  await social.setContent(`<html lang="fr"><body style="margin:0;background:#10213e;color:white;font-family:Arial,sans-serif"><div style="padding:64px 72px"><img src="http://127.0.0.1:4173/brand/clementplane-logo-light.svg" style="width:280px;height:auto"><p style="color:#a7c3ff;letter-spacing:2px;font-size:19px;margin:55px 0 22px">FORMATEURS INDÉPENDANTS & ORGANISMES</p><h1 style="font-size:64px;line-height:1.1;max-width:1000px;margin:0">Votre activité de formateur,<br><span style="color:#b4d2ff">organisée au même endroit.</span></h1><p style="font-size:24px;color:#dce7ff;margin:34px 0 0">Planning · Missions · Documents · Suivi d’activité</p></div></body></html>`);
  await social.locator('img').evaluate(img => img.decode());
  await social.screenshot({ path: `${directory}/partage-social.jpg`, type: 'jpeg', quality: 88 });
  await secondContext.close();
  console.log('Eight images generated from local fictitious data.');
} finally {
  await browser.close();
  for (const server of servers) await new Promise(resolve => server.httpServer.close(resolve));
}
