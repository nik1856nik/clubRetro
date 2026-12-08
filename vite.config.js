import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const target = process.env.CATALOG_PROXY_TARGET || 'http://127.0.0.1:3001';
const proxy = { '/api': target, '/uploads': target };

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
});
