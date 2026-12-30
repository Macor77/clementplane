import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pages } from '../../src/site/content.js';

const vercelConfigPath = path.join(process.cwd(), 'vercel.json');

describe('Vercel static asset routing', () => {
  it('serves public HTML and existing assets before the member SPA fallback', () => {
    const config = JSON.parse(fs.readFileSync(vercelConfigPath, 'utf8'));

    const destinations = config.routes.filter(route => !route.continue);
    const filesystemIndex = destinations.findIndex(route => route.handle === 'filesystem');
    expect(filesystemIndex).toBeGreaterThanOrEqual(0);
    expect(destinations.at(-1)).toEqual({ src: '/(.*)', dest: '/index.html' });
    expect(filesystemIndex).toBeLessThan(destinations.length - 1);
    const rewrites = destinations.slice(0, filesystemIndex);
    const matching = pathname => rewrites.find(route => new RegExp(`^${route.src}$`).test(pathname));
    for (const pathname of ['/tutorials/pdf/Clementplane_Tutoriel_Creer_Une_Mission.pdf', '/brand/clementplane-logo.svg', '/google-calendar-callback.html', '/sitemap.xml', '/formateur/planning', '/formateurs/recherche', '/missions/mission-id']) {
      expect(matching(pathname), pathname).toBeUndefined();
    }
    for (const page of pages.filter(page => page.path !== '/')) {
      for (const pathname of [page.path, page.path + '/']) {
        const route = matching(pathname);
        expect(route, pathname).toBeDefined();
        expect(pathname.replace(new RegExp(`^${route.src}$`), route.dest)).toBe(page.path + '/index.html');
      }
    }
    const callback = config.routes.find(route => route.src === '/google-calendar-callback.html');
    expect(callback?.continue).toBe(true);
    expect(callback?.headers['Cache-Control']).toBe('no-store');
    expect(callback?.headers['Referrer-Policy']).toBe('no-referrer');
  });
});
