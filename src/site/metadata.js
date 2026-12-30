import { SITE_ORIGIN, structuredData } from './content';

export function metadataValues(page, preview = false) {
  return {
    title: page.title,
    canonical: SITE_ORIGIN + page.path,
    meta: {
      description: page.description,
      robots: preview ? 'noindex,nofollow' : 'index,follow',
      'og:type': page.key === 'guide' ? 'article' : 'website',
      'og:locale': 'fr_FR',
      'og:site_name': 'Clementplane',
      'og:title': page.title,
      'og:description': page.description,
      'og:url': SITE_ORIGIN + page.path,
      'og:image': `${SITE_ORIGIN}/landing/current/partage-social.jpg`,
      'og:image:width': '1200',
      'og:image:height': '630',
      'og:image:alt': 'Clementplane — planning, missions, documents et suivi d’activité',
      'twitter:card': 'summary_large_image',
      'twitter:title': page.title,
      'twitter:description': page.description,
      'twitter:image': `${SITE_ORIGIN}/landing/current/partage-social.jpg`,
    },
    jsonld: structuredData(page),
  };
}

// Metadata is shared by the build and client. Restore it when an SPA member route
// replaces the public page, rather than leaving another page's title in place.
export function applySiteMetadata(page, preview) {
  const data = metadataValues(page, preview);
  const previousTitle = document.title;
  const changes = [];
  document.title = data.title;
  function set(selector, tag, attributes, text) {
    let node = document.head.querySelector(selector);
    const existed = Boolean(node);
    if (!node) { node = document.createElement(tag); document.head.appendChild(node); }
    const previous = [...node.attributes].map(attribute => [attribute.name, attribute.value]);
    const previousText = node.textContent;
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
    if (text !== undefined) node.textContent = text;
    changes.push(() => { if (!existed) node.remove(); else { [...node.attributes].forEach(attribute => node.removeAttribute(attribute.name)); previous.forEach(([key, value]) => node.setAttribute(key, value)); node.textContent = previousText; } });
  }
  set('link[rel="canonical"]', 'link', { rel: 'canonical', href: data.canonical });
  Object.entries(data.meta).forEach(([name, content]) => {
    const attribute = name.startsWith('og:') ? 'property' : 'name';
    set(`meta[${attribute}="${name}"]`, 'meta', { [attribute]: name, content });
  });
  set('script[data-site-schema]', 'script', { type: 'application/ld+json', 'data-site-schema': '' }, JSON.stringify(data.jsonld));
  return () => { document.title = previousTitle; changes.reverse().forEach(restore => restore()); };
}
