import { getSitePage } from './site/content.js';
import './site/site.css';

const publicPage = getSitePage(window.location.pathname);
const marketingHost = ['www.clementplane.fr', 'clementplane.fr'].includes(window.location.hostname);
if (import.meta.env.VITE_PUBLIC_SITE_PREVIEW === 'true' || (publicPage && (publicPage.path !== '/' || marketingHost))) {
  import('./site/browser.jsx');
} else {
  // Keep the existing authenticated home, member routes and PWA lifecycle.
  import('./appEntry.jsx');
}
