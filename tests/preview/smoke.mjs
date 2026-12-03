import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

const origin = process.env.RECIPE_TEST_ORIGIN || 'http://127.0.0.1:4219';
const fixtureFile = fileURLToPath(new URL('./recette-test.png', import.meta.url));

test('le véritable espace formateur manipule les données de recette', async () => {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  const browser = await chromium.launch({ executablePath });
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    page.setDefaultTimeout(5000);
    const outsideRequests = [];
    const errors = [];
    page.on('request', request => {
      if (!request.url().startsWith(origin + '/')) outsideRequests.push(request.url());
    });
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(origin + '/formateur/planning');
    await expect(page.getByRole('heading', { name: 'Mon planning' })).toBeVisible();
    await expect(page.getByText('Camille Démo', { exact: true })).toBeVisible();
    await expect(page.getByText(/1 proposition de mission en attente/)).toBeVisible();
    await page.getByText('Recette · données fictives', { exact: true }).click();
    await page.getByRole('button', { name: 'Simuler une proposition' }).click();
    await expect(page.getByText(/2 propositions de missions en attente/)).toBeVisible();
    await page.getByText('Recette · données fictives', { exact: true }).click();
    await page.getByRole('link', { name: 'Voir les propositions' }).click();
    await page.locator('article').filter({ has: page.getByRole('heading', { name: /Prévention incendie/ }) })
      .getByRole('button', { name: 'Voir la proposition' }).click();
    await page.getByRole('button', { name: 'Accepter la mission' }).click();
    await expect(page.getByText(/1 proposition de mission en attente/)).toBeVisible();

    await page.goto(origin + '/formateur/missions/nouvelle');
    await page.getByLabel('Client final').fill('Client fictif ajouté');
    await page.getByLabel('Code postal *', { exact: true }).fill('75000');
    await page.getByLabel('Ville *', { exact: true }).fill('Paris');
    await page.getByLabel('Date 1', { exact: true }).fill(new Date().toISOString().slice(0, 10));
    await page.getByRole('button', { name: 'Enregistrer la mission' }).click();
    await expect(page).toHaveURL(/\/formateur\/missions(?:\/personnelles\/[\w-]+|\?[^#]*)?$/);
    await expect(page.getByText('Client fictif ajouté', { exact: true }).first()).toBeVisible();

    await page.goto(origin + '/formateur/bilans');
    await page.getByRole('link', { name: /Initiation secourisme/ }).click();
    await page.getByLabel('Formation réalisée').selectOption('done');
    await page.getByLabel('Tarif total déclaré (€)', { exact: true }).fill('640');
    await page.getByLabel('Base du montant déclaré').selectOption('HT');
    await page.getByLabel('Apprenants entièrement formés').fill('8');
    await page.getByLabel('Durée réellement animée (jours)').fill('1');
    await page.getByLabel('Durée réellement animée (heures)').fill('7');
    await page.getByRole('button', { name: 'Enregistrer le bilan' }).click();
    await expect(page.getByText('Bilan enregistré.')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('link', { name: /Initiation secourisme/ })).toHaveCount(0);

    await page.goto(origin + '/formateur/dossier');
    await expect(page.getByText(/Expiration prochaine.*Partagé avec Campus Horizon Démo/)).toBeVisible();
    await page.getByRole('button', { name: 'Déposer un document' }).click();
    await page.locator('input[name="documentFile"]').setInputFiles(fixtureFile);
    await page.getByLabel('Intitulé').fill('Attestation de recette ajoutée');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByText('Document enregistré.', { exact: true })).toBeVisible();
    const document = page.locator('.dos-list li').filter({ hasText: 'Attestation de recette ajoutée' });
    await document.getByText('Gérer le document').click();
    const downloadPromise = page.waitForEvent('download');
    await document.getByRole('button', { name: 'Télécharger' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('Attestation de recette ajoutée.png');

    await page.goto(origin + '/formateur/mes-of');
    await expect(page.getByText('Campus Horizon Démo', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Atelier Boréal Démo', { exact: true }).first()).toBeVisible();
    const statuses = await page.evaluate(async () => Promise.all([
      fetch('https://outside.example.invalid/').then(res => res.status),
      fetch('https://supabase-recette.invalid/functions/v1/send-transactional-email', { method: 'POST' }).then(res => res.status),
      fetch('https://supabase-recette.invalid/functions/v1/google-calendar', { method: 'POST' }).then(res => res.status),
      fetch('https://dossier-recette.invalid/v1/guest-file', { method: 'POST' }).then(res => res.status),
    ]));
    expect(statuses).toEqual([400, 400, 400, 400]);
    await page.evaluate(() => {
      const link = document.createElement('a');
      link.textContent = 'Lien externe de test';
      link.href = 'mailto:destinataire@example.invalid';
      document.body.append(link);
    });
    const blockedLink = page.getByText('Lien externe de test');
    await expect(blockedLink).toHaveAttribute('aria-disabled', 'true');
    await expect(blockedLink).not.toHaveAttribute('href', /./);

    await page.goto(origin + '/dossier-invite.html');
    await expect(page.getByRole('heading', { name: 'Lien indisponible dans la recette' })).toBeVisible();
    expect(outsideRequests).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
});
