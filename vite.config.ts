/// <reference types="vitest" />
import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,
    port: 5173,
  },
  test: {
    include: ['shared/**/*.test.ts', 'src/**/*.test.ts'],
    exclude: ['**/*.int.test.ts', '**/node_modules/**'],
    environment: 'jsdom',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
