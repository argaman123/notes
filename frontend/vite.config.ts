import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Service worker: after the first visit the app opens from the device, instantly and offline.
    // New builds install in the background and apply on the next open.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      manifest: false, // public/manifest.webmanifest
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}'],
        // Only the alphabets actually used; other font subsets still load on demand if ever needed.
        globIgnores: ['**/*-{cyrillic,cyrillic-ext,greek,vietnamese,math,symbols}-*.woff2', '**/icon-512.png', '**/icon-maskable-512.png'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  server: {
    host: '0.0.0.0',
    port: 5180,
    strictPort: true,
    allowedHosts: true,
    proxy: { '/api': 'http://127.0.0.1:8765' },
  },
})
