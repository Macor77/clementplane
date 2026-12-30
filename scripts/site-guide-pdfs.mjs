// Print only the reviewed article from the real public HTML. No remote service or customer data.
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { mkdir } from 'node:fs/promises';
import { guides } from '../src/site/content.js';
const server = await preview({ preview: { host: '127.0.0.1', port: 4225, strictPort: true } });
const browser = await chromium.launch({ ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}), args: ['--no-sandbox'] });
try {
  await mkdir('public/tutorials/current', { recursive: true });
  const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  const page = await context.newPage();
  for (const guide of guides) {
    await page.goto(`http://127.0.0.1:4225/tutoriels/${guide.id}`);
    await page.pdf({ path: `public/tutorials/current/${guide.id}.pdf`, format: 'A4', printBackground: true, margin: { top: '18mm', bottom: '18mm', left: '18mm', right: '18mm' }, displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="font:9px Arial;color:#526178;width:100%;padding:0 18mm;display:flex;justify-content:space-between"><span>Clementplane · Guide du 30 décembre 2026 · www.clementplane.fr</span><span class="pageNumber"></span></div>',
    });
  }
  console.log(`${guides.length} current public guides exported to PDF.`);
  await context.close();
} finally { await browser.close(); await new Promise(resolve => server.httpServer.close(resolve)); }
