import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { fixture } from '../support/activity-fixture';

async function versionedSite() {
  const worker = await readFile(resolve(process.env.DOSSIER_TEST_PREVIEW_DIR || 'dist', 'sw.js'), 'utf8');
  let revision = 1;
  const server = http.createServer((request, response) => {
    if (request.url.split('?')[0] === '/sw.js') {
      response.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' });
      response.end(worker + '\n/* Révision de recette ' + revision + ' */');
      return;
    }
    const asset = http.get({ hostname: '127.0.0.1', port: 4173, path: request.url }, upstream => {
      response.writeHead(upstream.statusCode, { ...upstream.headers, 'Content-Security-Policy': "style-src 'self' 'unsafe-inline'; font-src 'self'" });
      upstream.pipe(response);
    });
    asset.on('error', () => { response.writeHead(502); response.end(); });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    update: () => { revision++; },
    close: () => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); },
  };
}

// Keep browser traffic to the worker and its cache native on both tabs.
async function trainerSession(page) {
  await fixture({
    addInitScript: (...args) => page.addInitScript(...args),
    route: async (_pattern, respond) => {
      await page.exposeFunction('pwaFixtureRequest', async (url, body) => {
        let response;
        await respond({
          request: () => ({ url: () => url, postDataJSON: () => body }),
          fulfill: result => { response = result; },
        });
        return response;
      });
    },
  });
  await page.addInitScript(() => {
    const network = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      if (url.hostname === 'dossier.example.invalid') return Response.json({ documents: [] });
      if (url.hostname !== 'example.supabase.co') return network(input, init);
      const result = await window.pwaFixtureRequest(request.url, request.body ? await request.json() : {});
      return new Response(result.body, { status: result.status, headers: { 'Content-Type': result.contentType } });
    };
  });
}

test('la mise à jour réelle du service worker préserve le brouillon, même activée depuis un autre onglet', async ({ page, context }) => {
  const site = await versionedSite();
  try {
    await trainerSession(page);
    await page.goto(site.url + '/formateur/missions/nouvelle');
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    const client = page.getByLabel('Client final');
    await client.fill('Client de recette à conserver');
    await expect(page.locator('html')).toHaveAttribute('data-trainer-draft', 'true');
    const before = await page.evaluate(() => performance.timeOrigin);
    site.update();
    await page.evaluate(async () => { const registration = await navigator.serviceWorker.ready; await registration.update(); });
    await expect(page.getByText('Une mise à jour est prête.', { exact: false })).toBeVisible();
    await expect(client).toHaveValue('Client de recette à conserver');

    const other = await context.newPage();
    await trainerSession(other);
    await other.goto(site.url + '/formateur/planning');
    await expect(other.getByRole('heading', { name: 'Mon planning' })).toBeVisible();
    await expect.poll(() => page.evaluate(async () => !(await navigator.serviceWorker.getRegistration()).waiting),
      { timeout: 12000 }).toBe(true);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(before);
    await expect(client).toHaveValue('Client de recette à conserver');

    page.once('dialog', dialog => dialog.accept());
    await Promise.all([
      page.waitForEvent('load'),
      page.getByRole('link', { name: /Retour aux missions/ }).click(),
    ]);
    await expect(page).toHaveURL(/\/formateur\/missions$/);
    expect(await page.evaluate(() => performance.timeOrigin)).toBeGreaterThan(before);
    await expect(page.getByRole('heading', { name: 'Toutes mes missions' })).toBeVisible();
    await other.close();
  } finally {
    await site.close();
  }
});
