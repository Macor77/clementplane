import React from 'react';
import { renderToString } from 'react-dom/server';
import PublicSite from './PublicSite';
import { metadataValues } from './metadata';

const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export function renderPage(template, page, preview = false) {
  const metadata = metadataValues(page, preview);
  const head = [
    `<title>${escape(metadata.title)}</title>`,
    `<link rel="canonical" href="${escape(metadata.canonical)}" />`,
    ...Object.entries(metadata.meta).map(([name, content]) => `<meta ${name.startsWith('og:') ? 'property' : 'name'}="${escape(name)}" content="${escape(content)}" />`),
    `<script type="application/ld+json" data-site-schema>${JSON.stringify(metadata.jsonld).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ');
  const markup = renderToString(<PublicSite path={page.path} preview={preview} />);
  return template.replace(/<title>[^<]*<\/title>/, head).replace('<div id="root"></div>', `<div id="root" data-site-prerendered>${markup}</div>`);
}
