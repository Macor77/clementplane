import { test, expect } from '@playwright/test';
import { prepare } from '../support/organization-navigation-fixture';


for (const width of [390, 1440]) {
  test(`navigation OF, onglets et saisies conservées · ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const api = await prepare(page);
    await page.goto('/');
    await expect(page).toHaveURL(/\/agenda$/);
    await expect(page.getByRole('heading', { name: 'Agenda', exact: true })).toBeVisible();
    const tabs = page.getByRole('navigation', { name: 'Rubriques Agenda' });
    await expect(tabs.getByRole('link', { name: 'Planning', exact: true })).toHaveAttribute('aria-current', 'page');
    const menu = page.locator(width === 390 ? '.mobile-navigation__drawer' : '.app-sidebar');
    const openMenu = async () => { if (width === 390) await page.getByRole('button', { name: 'Ouvrir le menu' }).click(); };
    await openMenu();
    const nav = menu.locator('nav').first();
    await expect(nav.getByRole('link')).toHaveText(['▦Agenda', '♙Formateurs', '⚙Configuration']);
    await expect(menu.getByRole('link', { name: /Carte|Accueil|Missions|Planning/ })).toHaveCount(0);
    await expect(menu.getByRole('link', { name: /Agenda/ })).toHaveAttribute('aria-current', 'page');
    if (width === 390) await page.keyboard.press('Escape');
    await tabs.getByRole('link', { name: 'Missions', exact: true }).click();
    await expect(page.locator('a.of-mission-row')).toBeVisible();
    await expect(tabs.getByRole('link', { name: 'Missions', exact: true })).toHaveAttribute('aria-current', 'page');
    await page.screenshot({ path: `test-results/of-missions-${width}.png`, fullPage: true });
    await tabs.getByRole('link', { name: 'Planning', exact: true }).click();
    await expect(page.locator('.calendar-card')).toBeVisible();
    await page.screenshot({ path: `test-results/of-agenda-${width}.png`, fullPage: true });
    await openMenu();
    await menu.getByRole('link', { name: /Configuration/ }).click();
    await expect(page.getByRole('heading', { name: 'Configuration', exact: true })).toBeVisible();
    const config = page.getByRole('navigation', { name: 'Rubriques Configuration' });
    await page.getByLabel('Prénom', { exact: true }).fill('Camille');
    await config.getByRole('link', { name: 'Mon organisme' }).click();
    await expect(page.locator('.of-settings-organization')).toContainText('OF Démo');
    await config.getByRole('link', { name: 'Paramètres', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Session', exact: true })).toBeVisible();
    await expect(page.getByLabel('Prénom', { exact: true })).toBeHidden();
    await config.getByRole('link', { name: 'Mon profil', exact: true }).click();
    await expect(page.getByLabel('Prénom', { exact: true })).toHaveValue('Camille');
    await page.screenshot({ path: `test-results/of-configuration-${width}.png`, fullPage: true });
    await openMenu();
    await menu.getByRole('link', { name: /Aide et ressources/ }).click();
    const help = page.getByRole('navigation', { name: 'Rubriques Aide et ressources' });
    await help.getByRole('link', { name: 'Nous contacter' }).click();
    await page.getByLabel('Votre message').fill('Brouillon de démonstration, sans envoi.');
    await help.getByRole('link', { name: 'Découvrir Clementplane' }).click();
    await expect(page.getByRole('heading', { name: 'Questions fréquentes' })).toBeVisible();
    await help.getByRole('link', { name: 'Nous contacter' }).click();
    await expect(page.getByLabel('Votre message')).toHaveValue('Brouillon de démonstration, sans envoi.');
    await page.screenshot({ path: `test-results/of-contact-${width}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(api.sends()).toBe(0);
    expect(api.privateReads()).toBe(0);
  });
}

test('favoris historiques, liens directs et compte à deux espaces', async ({ page }) => {
  await prepare(page, { dual: true });
  for (const [source, target] of [
    ['/planning?source=favori', '/agenda?source=favori'],
    ['/parametres', '/configuration/parametres'],
    ['/decouvrir#contact', '/aide/contact'],
    ['/decouvrir#faq', '/aide/decouvrir#faq'],
    ['/carte', '/listing'],
    ['/configuration', '/configuration/profil'],
  ]) {
    await page.goto(source);
    await expect(page).toHaveURL('http://127.0.0.1:4173' + target);
    await expect(page.locator('.app-sidebar')).toBeVisible();
  }
  await page.goto('/agenda');
  await page.getByRole('navigation', { name: 'Rubriques Agenda' }).getByRole('link', { name: 'Missions' }).click();
  await page.goBack();
  await expect(page).toHaveURL(/\/agenda$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Agenda', exact: true })).toBeVisible();
});

test('une erreur de planning laisse les rubriques accessibles', async ({ page }) => {
  await prepare(page, { fail: true });
  await page.goto('/agenda');
  await expect(page.getByText('Planning temporairement indisponible')).toBeVisible();
  await page.getByRole('link', { name: /Configuration/ }).click();
  await expect(page.getByRole('heading', { name: 'Configuration', exact: true })).toBeVisible();
});
