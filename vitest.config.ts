import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'content/**/*.test.ts', 'frontend/src/**/*.test.ts'],
    environment: 'node',
  },
});
