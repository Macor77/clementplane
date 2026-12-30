import { test, expect } from '@playwright/test';
import { pages, SITE_ORIGIN } from '../../../src/site/content.js';

test.beforeEach(async ({ context }) => {
  await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await context.route('https://fonts.gstatic.com/**', route => route.abort());
  await context.route('https://example.supabase.co/**', route => route.fulfill({ json: [] }));
});

test('every public route has useful HTML, unique metadata, valid schema and a sitemap entry before JavaScript', async ({ request }) => {
  const titles = new Set(), descriptions = new Set();
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const page of pages) {
    const response = await request.get(page.path);
    expect(response.status(), page.path).toBe(200);
    const html = await response.text();
    expect(html, page.path).toContain('data-site-prerendered');
    expect(html, page.path).toMatch(/<h1[ >]/);
    expect(html, page.path).toContain(`href="${SITE_ORIGIN}${page.path}"`);
    expect(html).toContain('<meta name="robots" content="index,follow"');
    const title = html.match(/<title>(.*?)<\/title>/)[1];
    const description = html.match(/<meta name="description" content="(.*?)"/)[1];
    expect(titles.has(title)).toBe(false); titles.add(title);
    expect(descriptions.has(description)).toBe(false); descriptions.add(description);
    const schema = JSON.parse(html.match(/<script type="application\/ld\+json" data-site-schema>(.*?)<\/script>/s)[1]);
    expect(schema['@graph'].find(node => node['@id'].endsWith('#page')).url).toBe(SITE_ORIGIN + page.path);
    expect(sitemap).toContain(`<loc>${SITE_ORIGIN}${page.path}</loc>`);
    expect(html).not.toContain('AggregateRating');
  }
  expect(sitemap.match(/<loc>/g)).toHaveLength(pages.length);
  expect(sitemap).not.toMatch(/connexion|dossier-invite|\/formateur\//);
});

test('the site remains readable and navigable without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  await context.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173/formateurs-independants');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Votre métier');
  await expect(page.locator('.site-header')).toHaveCSS('position', 'sticky');
  await page.getByRole('link', { name: 'Tous les tutoriels', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Une action');
  await page.locator('.site-guide-card h3 a').first().click();
  await expect(page.locator('.site-guide-steps li')).toHaveCount(4);
  await context.close();
});

for (const width of [320, 390, 768, 1440]) test(`public pages fit ${width}px and load images without hydration errors`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  for (const route of ['/', '/formateurs-independants', '/organismes-de-formation', '/tutoriels', '/contact']) {
    await page.goto(route);
    await expect(page.locator('.site-public')).toBeVisible();
    expect(await page.locator('h1').count()).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route).toBe(true);
    for (const image of await page.locator('.site-screen img').all()) {
      await image.scrollIntoViewIfNeeded();
      await expect.poll(() => image.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
    }
    if (route === '/') { await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `test-results/public-home-${width}.png`, fullPage: true }); }
  }
  expect(errors).toEqual([]);
});

test('mobile menu, profile selection and FAQ work with keyboard and focus restoration', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/formateurs-independants');
  const toggle = page.getByRole('button', { name: 'Menu du site', exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('navigation', { name: 'Navigation mobile', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const account = page.getByRole('button', { name: 'Créer mon compte', exact: true });
  await account.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('a[href="https://app.clementplane.fr/inscription"]')).toBeVisible();
  await expect(dialog.locator('a[href="https://app.clementplane.fr/inscription-organisme"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(account).toBeFocused();
  await page.locator('.site-faq summary').first().click();
  await expect(page.locator('.site-faq details').first()).toHaveAttribute('open', '');
});

test('profile filters and reviewed guide navigation work', async ({ page }) => {
  await page.goto('/tutoriels');
  const before = await page.locator('.site-guide-card').count();
  await page.getByRole('group', { name: 'Filtrer les tutoriels par profil' }).getByRole('button', { name: 'Formateurs', exact: true }).click();
  expect(await page.locator('.site-guide-card').count()).toBeLessThan(before);
  await expect(page.getByRole('group', { name: 'Filtrer les tutoriels par profil' }).getByRole('button', { name: 'Formateurs', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Tous les guides', exact: true }).click();
  await expect(page.locator('.site-guide-card')).toHaveCount(before);
  await page.locator('.site-guide-card h3 a').first().click();
  await expect(page).toHaveURL(/\/tutoriels\/partager-disponibilites\/?$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ajouter et partager ses disponibilités');
});

test('contact preserves input on failure, prevents duplicate submission and confirms only server success', async ({ page }) => {
  let count = 0, release;
  await page.route('https://example.supabase.co/functions/v1/submit-public-contact', async route => {
    count++;
    const payload = route.request().postDataJSON();
    expect(payload.email).toBe('camille@example.invalid');
    expect(payload.website).toBe('');
    expect(payload.startedAt).toBeGreaterThan(0);
    if (count === 1) return route.fulfill({ status: 503, json: { success: false } });
    await new Promise(resolve => { release = resolve; });
    return route.fulfill({ json: { success: true } });
  });
  await page.goto('/contact');
  await page.getByLabel('Prénom', { exact: true }).fill('Camille');
  await page.getByLabel('Nom', { exact: true }).fill('Démo');
  await page.getByLabel('E-mail', { exact: true }).fill('camille@example.invalid');
  await page.getByLabel('Votre message', { exact: true }).fill('Message de test local, jamais envoyé.');
  await page.getByRole('button', { name: 'Envoyer mon message' }).click();
  await expect(page.getByRole('alert')).toContainText('Votre saisie est conservée');
  await expect(page.getByLabel('Votre message')).toHaveValue('Message de test local, jamais envoyé.');
  await page.getByRole('button', { name: 'Envoyer mon message' }).click();
  await expect(page.getByRole('button', { name: 'Envoi en cours…' })).toBeDisabled();
  await expect.poll(() => count).toBe(2);
  expect(await page.getByText('Merci. Votre message a bien été transmis à Clementplane.').count()).toBe(0);
  release();
  await expect(page.getByRole('status')).toContainText('a bien été transmis');
  await expect(page.getByLabel('Votre message')).toHaveValue('');
  expect(count).toBe(2);
});

test('video shortcut reaches the published tutorials without loading a third-party player', async ({ page }) => {
  const thirdParty = [];
  page.on('request', request => { if (/youtube|ytimg|googlevideo/.test(request.url())) thirdParty.push(request.url()); });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/tutoriels');
  const jump = page.getByRole('link', { name: /Voir les tutoriels vidéo/ });
  await expect(jump).toBeInViewport();
  await jump.click();
  await expect(page).toHaveURL(/#videos$/);
  await expect(page.getByRole('heading', { name: 'Les gestes expliqués en vidéo.' })).toBeInViewport();
  await expect(page.locator('#videos a[href^="https://www.youtube.com/shorts/"]')).toHaveCount(8);
  await expect(page.locator('#videos')).toContainText('Pour les comptes admis au pilote facturation.');
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(thirdParty).toEqual([]);
});

test('pricing replaces the free promise and current guide PDFs are downloadable', async ({ page, request }) => {
  const redirect = await request.get('/gratuite-et-acces', { maxRedirects: 0 });
  expect(redirect.status()).toBe(308);
  expect(redirect.headers().location).toBe('/tarifs');
  await page.goto('/tarifs');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Une offre qui évolue avec vos besoins.');
  await expect(page.locator('main')).toContainText('seule la fonctionnalité de facturation est envisagée comme payante');
  await expect(page.locator('main')).not.toContainText(/gratuit|Outlook/i);
  for (const { guide } of pages.filter(page => page.key === 'guide')) {
    const response = await request.get(guide.pdf);
    expect(response.status(), guide.id).toBe(200);
    expect(response.headers()['content-type']).toContain('application/pdf');
    expect((await response.body()).subarray(0, 5).toString()).toBe('%PDF-');
  }
  await page.goto('/organismes-de-formation');
  await expect(page.locator('.site-public')).toHaveClass(/site-audience-organization/);
  await expect(page.locator('.site-hero .site-audience-labels')).toHaveText('Organismes de formation');
  await page.goto('/formateurs-independants');
  await expect(page.locator('.site-public')).toHaveClass(/site-audience-trainer/);
  await expect(page.locator('.site-hero .site-audience-labels')).toHaveText('Formateurs indépendants');
  await expect(page.locator('#agenda')).toContainText('Google Agenda et Outlook');
});
