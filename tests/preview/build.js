import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const fromRoot = path => fileURLToPath(new URL('../../' + path, import.meta.url));

export function recipeEnabled(env) {
  if (env.VERCEL_ENV === 'preview') {
    return env.VERCEL_GIT_COMMIT_REF === 'feature/v1.9.0-navigation-formateur';
  }
  return !env.VERCEL && !env.VERCEL_ENV && env.CLEMENTPLANE_LOCAL_RECIPE === '1';
}

const recipeEnv = {
  VITE_SUPABASE_URL: 'https://supabase-recette.invalid',
  VITE_SUPABASE_ANON_KEY: 'recette-fictive',
  VITE_DOSSIER_API: 'https://dossier-recette.invalid',
  VITE_DOSSIER_ENABLED: 'true',
  VITE_GOOGLE_CALENDAR_ENABLED: 'false',
  VITE_MICROSOFT_CALENDAR_ENABLED: 'false',
  VITE_MICROSOFT_CALENDAR_PILOT: 'false',
};

const csp = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'none'",
  "object-src 'none'", "frame-src 'none'", "worker-src 'none'",
  "form-action 'none'", "base-uri 'none'",
].join('; ');

function readAssets(paths) {
  return paths.flatMap(path => {
    const location = fromRoot('public/' + path);
    if (!/\.[a-z0-9]+$/i.test(path)) {
      return readAssets(readdirSync(location).map(name => path + '/' + name));
    }
    return [{ type: 'asset', fileName: path, source: readFileSync(location) }];
  });
}

export function recipeConfig() {
  return {
    publicDir: false,
    // Only the explicit values below are exposed, even when building in a linked project.
    envPrefix: [],
    define: Object.fromEntries(Object.entries(recipeEnv).map(([key, value]) => [
      'import.meta.env.' + key, JSON.stringify(value),
    ])),
    plugins: [{
      name: 'clementplane-recipe',
      enforce: 'pre',
      resolveId(source) {
        if (/^\.{1,2}\/.*lib\/supabaseClient(?:\.js)?$/.test(source)) {
          return fromRoot('tests/preview/supabase.js');
        }
      },
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return html
            .replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="robots" content="noindex,nofollow" />
    <meta name="referrer" content="no-referrer" />`)
            .replaceAll(/^\s*<link[^>]+https:\/\/fonts\.[^>]+>\n/gm, '\n')
            .replace('/src/main.jsx', '/tests/preview/main.jsx')
            .replace('<title>Clementplane</title>', '<title>Clementplane · Recette fictive</title>');
        },
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'recette-test.png', source: readFileSync(fromRoot('tests/preview/recette-test.png')) });
        for (const asset of readAssets(['brand', 'icons', 'favicon.ico', 'apple-touch-icon.png', 'tutorials'])) {
          this.emitFile(asset);
        }
      },
    }],
  };
}
