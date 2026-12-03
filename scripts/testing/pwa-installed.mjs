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
  const originalPage = await context.newCDPSession(page);
  const { targetInfo } = await originalPage.send('Target.getTargetInfo');
  const originalWindow = await control.send('Browser.getWindowForTarget', { targetId: targetInfo.targetId });
  const { targetId } = await control.send('PWA.launch', { manifestId, url: agenda });
  const appWindow = await control.send('Browser.getWindowForTarget', { targetId });
  assert.notEqual(appWindow.windowId, originalWindow.windowId, 'Chrome a ouvert une fenêtre distincte.');

  // Chrome can register its intermediate tab before attaching the app window to Playwright.
  let proof;
  let observed = [];
  for (let attempt = 0; attempt < 30 && !proof; attempt++) {
    observed = [];
    for (const candidate of context.pages()) {
      try {
        const view = await candidate.evaluate(() => ({
          origin: location.origin,
          page: location.pathname,
          mode: ['standalone', 'browser', 'minimal-ui', 'fullscreen', 'window-controls-overlay'].find(mode => matchMedia('(display-mode: ' + mode + ')').matches),
          asset: document.querySelector('script[type=module][src]')?.getAttribute('src'),
        }));
        observed.push(view);
        if (view.origin === origin && view.mode === 'standalone' && view.asset) {
          proof = view;
          break;
        }
      } catch (error) {
        if (!/closed|destroyed|navigation/i.test(error.message)) throw error;
      }
    }
    if (!proof) await new Promise(resolve => setTimeout(resolve, 750));
  }
  console.log('Fenêtres observées', observed);
  assert.ok(proof, 'Le site officiel affiche la PWA en mode autonome.');
  console.log('PWA installée et ouverte dans sa propre fenêtre', proof);
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
