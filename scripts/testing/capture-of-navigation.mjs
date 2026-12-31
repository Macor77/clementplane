// Run against the local, fictitious example.supabase.co build only.
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { prepare } from '../../tests/e2e/support/organization-navigation-fixture.js';
const base = 'http://127.0.0.1:4173';
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox'] });
try {
  await mkdir('public/tutorials/images/of-navigation', { recursive: true });
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 980 } });
    await page.route('**/*', route => {
      const host = new URL(route.request().url()).hostname;
      return ['127.0.0.1', 'example.supabase.co'].includes(host) ? route.continue() : route.abort();
    });
    await prepare(page);
    for (const [name, path, selector] of [
      ['agenda', '/agenda', '.calendar-card'],
      ['missions', '/missions', 'a.of-mission-row'],
      ['profil', '/configuration/profil', 'input[name="firstName"]'],
      ['organisme', '/configuration/organisme', '.of-settings-organization'],
      ['parametres', '/configuration/parametres', '.of-settings-page h2:visible'],
      ['aide', '/aide/decouvrir', '.discover-hero'],
      ['contact', '/aide/contact', '.discover-contact'],
    ]) {
      await page.goto(base + path);
      await page.locator(selector).first().waitFor({ state: 'visible' });
      await page.screenshot({ path: `public/tutorials/images/of-navigation/${name}-${width}.png`, fullPage: false });
    }
    await page.close();
  }
} finally { await browser.close(); }
