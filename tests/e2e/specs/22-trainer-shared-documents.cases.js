import { test, expect } from '@playwright/test';
import { organizationsFixture, profileFromMail, sharedIdentifiers } from '../support/shared-documents-fixture';

const { orgA, orgB, otherOrg, camille } = sharedIdentifiers;

test.describe('documents partagés côté OF', () => {
  for (const width of [390, 1440]) {
    test(`lien du courriel vers la fiche puis les pièces du bon OF · ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const signedIn = width === 390;
      const fixture = await organizationsFixture(page, { signedIn });
      await page.goto(profileFromMail());
      if (!signedIn) {
        await page.locator('input[type=email]').fill('of@example.invalid');
        await page.locator('input[type=password]').fill('mot-de-passe-de-recette');
        await page.getByRole('button', { name: 'Se connecter' }).click();
      }
      const cta = page.getByRole('link', { name: 'Documents partagés', exact: true });
      await expect(cta).toBeVisible();
      await expect(page.getByText('Note privée OF B', { exact: true })).toBeVisible();
      await expect(page.getByText('Note privée OF A', { exact: true })).toHaveCount(0);
      expect(fixture.profileReads).not.toContain(orgA);
      await expect(page.getByText('Attestation SST de Camille')).toHaveCount(0);
      expect(fixture.calls).toEqual([]);

      await cta.click();
      await expect(page).toHaveURL(url => url.pathname === '/dossiers-recus' && url.searchParams.get('formateur') === camille && url.searchParams.get('org') === orgB);
      const certificate = page.getByText('Attestation SST de Camille', { exact: true });
      await expect(certificate).toHaveCount(1);
      await expect(certificate).toBeVisible();
      await expect(page.getByText('Habilitation de Camille')).toBeVisible();
      await expect(page.getByText('CV de Lou')).toHaveCount(0);
      await expect(page.getByText('Pièce réservée à OF A')).toHaveCount(0);
      expect(fixture.calls.filter(c => c.action === 'inbox')).toContainEqual({ action: 'inbox', org: orgB, trainer_id: camille });

      const habilitation = page.getByRole('listitem').filter({ hasText: 'Habilitation de Camille' });
      await habilitation.getByRole('button', { name: 'Consulter' }).click();
      await expect(page.getByRole('img', { name: 'Habilitation de Camille · page 1' })).toHaveJSProperty('naturalWidth', 4);
      expect(fixture.calls.at(-1)).toMatchObject({ action: 'file', org: orgB, share: 'complement', doc: 'habilitation' });
      const download = page.waitForEvent('download');
      await habilitation.getByRole('button', { name: 'Télécharger' }).click();
      expect((await download).suggestedFilename()).toBe('Habilitation de Camille.png');

      fixture.revokeCamille();
      await habilitation.getByRole('button', { name: 'Consulter' }).click();
      await expect(page.getByRole('alert')).toContainText('indisponible');
      await expect(page.getByRole('img', { name: 'Habilitation de Camille · page 1' })).toHaveCount(0);
      await page.reload();
      await expect(page.getByText(/aucun (document|dossier|partage|fichier|justificatif)/i)).toBeVisible();
      await expect(certificate).toHaveCount(0);
      await expect(page.getByText('CV de Lou')).toHaveCount(0);
    });
  }

  test('navigation depuis Formateurs et ancien lien général', async ({ page }) => {
    const fixture = await organizationsFixture(page);
    await page.goto('/listing');
    const tabs = page.getByRole('navigation', { name: 'Rubriques des formateurs' });
    const link = tabs.getByRole('link', { name: 'Dossiers reçus' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', `/dossiers-recus?org=${orgA}`);
    await expect(page.getByRole('navigation', { name: 'Navigation principale' }).getByText('Dossiers reçus')).toHaveCount(0);
    await link.click();
    await expect(page.getByRole('heading', { name: 'Dossiers reçus' })).toBeVisible();
    await page.getByRole('button', { name: 'Voir les documents' }).click();
    await expect(page.getByText('Pièce réservée à OF A')).toBeVisible();
    await page.goto('/dossiers-recus');
    await expect(page.getByText('Camille Martin', { exact: true })).toBeVisible();
    expect(fixture.calls.filter(c => c.action === 'inbox').every(c => c.org === orgA && !c.trainer_id)).toBe(true);
  });

  test('un serveur intermédiaire fournit les partages identifiés avant leurs pièces', async ({ page }) => {
    const fixture = await organizationsFixture(page, { inboxFormat: 'identified' });
    await page.goto(`/dossiers-recus?formateur=${camille}&org=${orgB}`);
    const open = page.getByRole('button', { name: 'Voir les documents' });
    await expect(open).toHaveCount(2);
    await open.first().click();
    await expect(page.getByText('Attestation SST de Camille', { exact: true })).toBeVisible();
    await expect(page.getByText('CV de Lou')).toHaveCount(0);
    expect(fixture.calls.filter(c => c.action === 'contents')).toEqual([{ action: 'contents', org: orgB, share: 'principal' }]);
  });

  test('un serveur ancien sans identifiants garde la consultation par organisme', async ({ page }) => {
    const fixture = await organizationsFixture(page, { inboxFormat: 'legacy' });
    await page.goto(`/dossiers-recus?formateur=${camille}&org=${orgB}`);
    await expect(page.getByRole('alert')).toContainText('temporairement indisponibles');
    await expect(page.getByRole('button', { name: 'Voir les documents' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Dossiers reçus' }).click();
    await expect(page.getByText('Lou Martin', { exact: true })).toBeVisible();
    expect(fixture.calls.at(-1)).toEqual({ action: 'inbox', org: orgB });
  });

  test('un lecteur sans habilitation documentaire ne voit aucune pièce', async ({ page }) => {
    const fixture = await organizationsFixture(page, { role: 'viewer' });
    await page.goto('/listing');
    await expect(page.getByRole('heading', { name: 'Formateurs', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Dossiers reçus' })).toHaveCount(0);
    await page.goto(profileFromMail());
    await expect(page.getByRole('heading', { name: 'Fiche formateur' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Documents partagés' })).toHaveCount(0);
    await page.goto(`/dossiers-recus?formateur=${camille}&org=${orgB}`);
    await expect(page.getByText(/accès indisponible/i)).toBeVisible();
    expect(fixture.calls).toEqual([]);
  });

  test('le lien pour un autre organisme ne bascule pas sur la première adhésion', async ({ page }) => {
    const fixture = await organizationsFixture(page);
    await page.goto(profileFromMail(otherOrg));
    await expect(page.getByText(/organisme.*(indisponible|accès)|accès.*organisme/i)).toBeVisible();
    await expect(page.getByText('Note privée OF A')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Documents partagés' })).toHaveCount(0);
    expect(fixture.profileReads).toEqual([]);
    expect(fixture.calls).toEqual([]);
  });
});
