import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { pages } from '../src/site/content.js';

if (!process.env.CLEMENTPLANE_SITE_PREVIEW_DIR) throw new Error('Set CLEMENTPLANE_SITE_PREVIEW_DIR to the isolated public build.');
const server = await preview({ build: { outDir: process.env.CLEMENTPLANE_SITE_PREVIEW_DIR }, preview: { host: '127.0.0.1', port: 4220, strictPort: true } });
const browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}), args: ['--no-sandbox'] });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const external = [], errors = [];
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') return route.continue();
    if (url.hostname === 'fonts.googleapis.com') return route.fulfill({ contentType: 'text/css', body: '' });
    if (url.hostname !== 'fonts.gstatic.com') external.push(url.origin + url.pathname);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  for (const entry of pages) {
    const response = await page.goto('http://127.0.0.1:4220' + entry.path);
    assert.equal(response.status(), 200, entry.path);
    assert.equal(await page.title(), entry.title);
    assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex,nofollow');
    assert.equal(await page.locator('.site-preview').count(), 1);
    assert.equal(await page.locator('h1').count(), 1);
  }
  await page.goto('http://127.0.0.1:4220/contact');
  assert.equal(await page.getByRole('button', { name: 'Envoyer mon message' }).isDisabled(), true);
  await page.goto('http://127.0.0.1:4220/formateurs-partenaires');
  assert.equal(await page.getByRole('button', { name: 'Envoyer ma candidature' }).isDisabled(), true);
  assert.deepEqual(external, [], 'No private API or email service may be contacted.');
  assert.deepEqual(errors, [], 'No rendering or hydration errors.');
  assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
  console.log(`${pages.length} preview pages passed: noindex, no API requests, no service worker, contact and partner application disabled.`);
  await context.close();
} finally {
  await browser.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
