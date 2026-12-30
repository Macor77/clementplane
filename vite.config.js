import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { PWA_OPTIONS } from './pwa.config.js'
import { recipeConfig, recipeEnabled } from './tests/preview/build.js'
import { siteBuildPlugin, sitePreviewRoutingPlugin } from './scripts/site-build.mjs'

export default defineConfig(({ command }) => {
  const recipe = command === 'build' && recipeEnabled(process.env)
  const sitePreview = process.env.VERCEL_ENV === 'preview'
    ? process.env.VERCEL_GIT_COMMIT_REF === 'feature/site-vitrine-seo-geo'
    : !process.env.VERCEL && !process.env.VERCEL_ENV && process.env.CLEMENTPLANE_SITE_PREVIEW === '1'
  const { plugins = [], ...overrides } = recipe ? recipeConfig() : {}
  const previewEnvironment = sitePreview ? {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://supabase-preview.invalid'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('public-site-preview'),
    'import.meta.env.VITE_DOSSIER_ENABLED': JSON.stringify('false'),
    'import.meta.env.VITE_GOOGLE_CALENDAR_ENABLED': JSON.stringify('false'),
    'import.meta.env.VITE_MICROSOFT_CALENDAR_ENABLED': JSON.stringify('false'),
  } : {}
  return {
    ...overrides,
    ...(sitePreview ? { envPrefix: [] } : {}),
    define: { ...overrides.define, ...previewEnvironment, 'import.meta.env.VITE_PUBLIC_SITE_PREVIEW': JSON.stringify(sitePreview ? 'true' : 'false') },
    plugins: [react(), ...plugins, ...(!recipe ? [sitePreviewRoutingPlugin(), siteBuildPlugin({ preview: sitePreview }), ...(!sitePreview ? [VitePWA(PWA_OPTIONS)] : [])] : [])],
    build: {
      rollupOptions: {
        input: recipe || sitePreview ? { app: 'index.html' } : { app: 'index.html', guest: 'dossier-invite.html' },
      },
    },
    base: '/',
    server: {
      host: '0.0.0.0',
      allowedHosts: [
        '.app.github.dev',
      ],
    },
  }
})
