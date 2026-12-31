import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the API is proxied, so the browser talks to one origin.
// For a separate deployment set VITE_API_URL (e.g. https://api.example.com).
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5180,
    proxy: { '/api': { target: process.env.API_PROXY || 'http://127.0.0.1:8100', changeOrigin: true } },
  },
});
