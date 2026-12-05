import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: {
    port: 5173,
    strictPort: true,
    // Same-origin in dev: the browser calls /api on 5173 and Vite forwards it to hms-api,
    // so the refresh cookie (path /api/v1/auth) is first-party. Production uses a Vercel rewrite (D01).
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
  preview: { port: 4173, strictPort: true },
});
