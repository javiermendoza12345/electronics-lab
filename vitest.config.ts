import { defineConfig } from 'vitest/config';
import { readReleases } from './frontend/build/releases.ts';

export default defineConfig({
  define: { __RELEASES__: JSON.stringify(readReleases()) },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'content/**/*.test.ts', 'frontend/src/**/*.test.ts'],
    environment: 'node',
  },
});
