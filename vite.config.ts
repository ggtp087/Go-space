/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Must match PORT in server/.env.
const API_PORT = 3001

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Tests: `npm test`; coverage (statements + branches, v8): `npm run coverage:web`.
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/**/*.test-data.ts', 'src/**/*.devcheck.ts', 'src/vite-env.d.ts', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage/web',
    },
  },
  server: {
    // The API server (server/). `npm run dev` starts it together with Vite;
    // every page's data comes from /api.
    proxy: {
      '/api': { target: `http://localhost:${API_PORT}`, changeOrigin: false },
    },
  },
})
