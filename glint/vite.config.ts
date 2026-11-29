import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Static, zero-backend build. `base: './'` keeps every asset path relative so the
// app can be hosted from any sub-path (GitHub Pages, Netlify, an S3 bucket, a USB stick).
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
  server: { port: 5173, host: '127.0.0.1' },
  preview: { port: 4173, host: '127.0.0.1' },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'src/**/*.test.ts'],
  },
} as never);
