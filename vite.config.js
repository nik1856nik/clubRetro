import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { seoBuild } from './scripts/seo-build.js';

export default defineConfig(({ mode }) => ({
  plugins: [react(), seoBuild(loadEnv(mode, process.cwd(), 'VITE_'))],
}));
