import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:3411';
export default defineConfig({
  testDir: './tests/browser',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: { baseURL: url, ...devices['Desktop Chrome'],
    channel: process.env.CAD_BROWSER_CHANNEL || undefined,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  webServer: { command: process.env.CAD_PREVIEW_PRODUCTION ? 'pnpm exec next start --hostname localhost --port 3411' : 'pnpm dev --hostname localhost --port 3411', url, timeout: 120_000 },
});
