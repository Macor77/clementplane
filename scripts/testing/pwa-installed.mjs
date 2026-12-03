import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const origin = 'https://app.clementplane.fr';
const agenda = origin + '/formateur/planning';
const profile = await mkdtemp(join(tmpdir(), 'clementplane-pwa-'));
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chrome',
  headless: false,
  viewport: null,
  locale: 'fr-FR',
});

try {
  const page = await context.newPage();
  await page.goto(agenda);
  await page.getByRole('button', { name: 'Se connecter' }).waitFor();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller || navigator.serviceWorker.getRegistration().then(r => r?.active?.state === 'activated'));
  const manifestId = await page.evaluate(async () => {
    const href = document.querySelector('link[rel=manifest]').href;
    const manifest = await (await fetch(href)).json();
    if (manifest.display !== 'standalone') throw new Error('Mode autonome absent du manifeste.');
    return new URL(manifest.id || manifest.start_url, href).href;
  });
  assert.equal(manifestId, origin + '/');
  const control = await context.browser().newBrowserCDPSession();
  await control.send('PWA.install', { manifestId, installUrlOrBundleUrl: agenda });
  await control.send('PWA.getOsAppState', { manifestId });
  await control.send('PWA.changeAppUserSettings', { manifestId, displayMode: 'standalone' });
  const launched = context.waitForEvent('page', { timeout: 30000 });
  const { targetId } = await control.send('PWA.launch', { manifestId, url: agenda });
  await launched;
  let app;
  for (const candidate of context.pages()) {
    const session = await context.newCDPSession(candidate);
    const { targetInfo } = await session.send('Target.getTargetInfo');
    await session.detach();
    if (targetInfo.targetId === targetId) {
      app = candidate;
      break;
    }
  }
  assert.ok(app, 'La fenêtre ouverte par Chrome figure parmi les pages du profil.');
  await app.getByRole('button', { name: 'Se connecter' }).waitFor();
  const actualMode = await app.evaluate(() => ['standalone', 'minimal-ui', 'browser', 'fullscreen', 'window-controls-overlay'].find(mode => matchMedia('(display-mode: ' + mode + ')').matches));
  assert.equal(actualMode, 'standalone', 'Mode de la fenêtre ouverte par Chrome');
  assert.equal(new URL(app.url()).origin, origin);
  const proof = await app.evaluate(() => ({
    mode: 'standalone',
    page: location.pathname,
    asset: document.querySelector('script[type=module][src]').getAttribute('src'),
  }));
  console.log('Application installée et ouverte dans sa propre fenêtre', proof);
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
