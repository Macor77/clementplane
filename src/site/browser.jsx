import React from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import PublicSite from './PublicSite';
import { getSitePage } from './content';

const root = document.getElementById('root');
const path = window.location.pathname;
const element = <React.StrictMode><PublicSite path={path} preview={import.meta.env.VITE_PUBLIC_SITE_PREVIEW === 'true'} /></React.StrictMode>;
// A service-worker navigation fallback can contain the home page's HTML. Hydrate
// only the exact page; a reload or old service worker must never mix two pages.
const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href');
const exactMarkup = getSitePage(path) && canonical === 'https://www.clementplane.fr' + getSitePage(path).path;
if (root.hasAttribute('data-site-prerendered') && exactMarkup) hydrateRoot(root, element);
else createRoot(root).render(element);
