import { defineConfig } from 'vitest/config';

// Integration tests hit the real Supabase project from .env. Run explicitly: npm run test:int
export default defineConfig({
  test: { include: ['src/**/*.int.test.ts'], testTimeout: 120_000 },
});
