import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { PWA_OPTIONS } from './pwa.config.js'
import { recipeConfig, recipeEnabled } from './tests/preview/build.js'

export default defineConfig(({ command }) => {
  const recipe = command === 'build' && recipeEnabled(process.env)
  const { plugins = [], ...overrides } = recipe ? recipeConfig() : {}
  return {
    ...overrides,
    plugins: [react(), ...plugins, ...(!recipe ? [VitePWA(PWA_OPTIONS)] : [])],
    build: {
      rollupOptions: {
        input: recipe ? { app: 'index.html' } : { app: 'index.html', guest: 'dossier-invite.html' },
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
