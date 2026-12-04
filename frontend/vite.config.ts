import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    // Wompi rechaza redirect-url con localhost/127.0.0.1; lvh.me resuelve a 127.0.0.1.
    allowedHosts: ['lvh.me'],
    host: true, // escuchar en IPv4 e IPv6 (lvh.me -> 127.0.0.1)
    proxy: {
      '/auth': 'http://localhost:3000',
      '/users': 'http://localhost:3000',
      '/people': 'http://localhost:3000',
      '/roles': 'http://localhost:3000',
      '/platform': 'http://localhost:3000',
      '/me': 'http://localhost:3000',
      '/user-memberships': 'http://localhost:3000',
      '/membership-plans': 'http://localhost:3000',
      // Ojo: '/access' (sin barra) también capturaba la ruta de la página
      // /access y la reenviaba al backend (404). Con '/access/' solo se
      // proxean los endpoints de la API (/access/logs, /access/verify-document).
      '/access/': 'http://localhost:3000',
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: true,
  },
})