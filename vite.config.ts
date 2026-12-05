import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: { host: true },
  test: {
    include: ['shared/**/*.test.ts', 'src/**/*.test.ts'],
    environment: 'jsdom',
  },
});