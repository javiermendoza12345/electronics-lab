import { defineConfig, devices } from '@playwright/test';

/**
 * Pruebas de extremo a extremo contra la build de producción (`vite preview`), con la
 * CSP estricta y el service worker activos. En local se puede usar el Chrome instalado
 * con PW_CHANNEL=chrome; en CI se usa el Chromium de Playwright.
 */
const channel = process.env['PW_CHANNEL'];

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://localhost:4173/',
    viewport: { width: 1400, height: 850 },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 850 }, ...(channel ? { channel } : {}) } }],
  webServer: {
    command: 'pnpm --filter @elab/frontend preview --port 4173 --strictPort',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env['CI'],
  },
});
