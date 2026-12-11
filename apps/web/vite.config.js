import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Same-origin routing: /api is proxied in development and served by the edge in containers.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { '/api': process.env.VITE_PROXY_TARGET ?? 'http://localhost:3000' } },
  preview: { port: 4173, proxy: { '/api': process.env.VITE_PROXY_TARGET ?? 'http://localhost:3000' } },
});
