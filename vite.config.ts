import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: true },
  test: { include: ['shared/**/*.test.ts', 'src/**/*.test.ts'] },
} as any);
