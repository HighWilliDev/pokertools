import { defineConfig } from 'vite'
import preact from '@preact/preset-vite'
import { VitePWA } from 'vite-plugin-pwa'

// Номер сборки — из GitHub Actions (run_number), локально 0
const build = process.env.BUILD_NUMBER ?? '0'

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(build) },
  worker: { format: 'es' },
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'favicon.svg'],
      manifest: {
        name: 'PokerTools',
        short_name: 'PokerTools',
        description: 'Покерные партии: стеки, докупы, расчёт и подсчёт фишек по фото',
        lang: 'ru',
        start_url: './',
        scope: './',
        display: 'standalone',
        // Камера снимает горизонтально — поворот экрана не запрещаем
        orientation: 'any',
        background_color: '#101713',
        theme_color: '#101713',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png}'] },
    }),
  ],
  test: { include: ['test/**/*.test.ts'] },
} as any)
