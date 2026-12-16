import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API runs on :8080 and Vite proxies /api to it, so the browser sees one origin.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': process.env.API_PROXY_TARGET ?? 'http://localhost:8080',
      '/actuator': process.env.API_PROXY_TARGET ?? 'http://localhost:8080',
    },
  },
});
