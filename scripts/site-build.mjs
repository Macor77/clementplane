import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import { pages, getSitePage, SITE_ORIGIN, CONTENT_DATE } from '../src/site/content.js';

export function sitePreviewRoutingPlugin() {
  return {
    name: 'clementplane-public-preview-routing',
    configurePreviewServer(server) {
      server.middlewares.use((request, _response, next) => {
        const url = new URL(request.url, 'http://localhost');
        if (/^\/gratuite-et-acces\/?$/.test(url.pathname)) { _response.writeHead(308, { Location: '/tarifs' + url.search }); _response.end(); return; }
        const page = getSitePage(url.pathname);
        if (page && page.path !== '/' && ['GET', 'HEAD'].includes(request.method)) request.url = `${page.path}/index.html${url.search}`;
        next();
      });
    },
  };
}

export function siteBuildPlugin({ preview = false } = {}) {
  let renderer, template, server;
  return {
    name: 'clementplane-public-pages',
    apply: 'build',
    enforce: 'post',
    async buildStart() {
      server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
      ({ renderPage: renderer } = await server.ssrLoadModule('/src/site/render.jsx'));
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        if (context.path !== '/index.html') return html;
        template = html;
        return renderer(html, pages[0], preview);
      },
    },
    generateBundle: {
      order: 'post',
      handler() {
        if (!template) throw new Error('Public rendering requires the application HTML entry.');
        for (const page of pages.slice(1)) this.emitFile({ type: 'asset', fileName: `${page.path.slice(1)}/index.html`, source: renderer(template, page, preview) });
        // The build produces a single authoritative sitemap from the published routes.
        this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(page => `  <url><loc>${SITE_ORIGIN}${page.path}</loc><lastmod>${CONTENT_DATE}</lastmod></url>`).join('\n')}\n</urlset>\n` });
      },
    },
    async closeBundle() { await server?.close(); },
  };
}
