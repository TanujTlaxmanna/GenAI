import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:3125', channel: process.env.PLATFORM_BROWSER_CHANNEL || undefined,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] } },
  webServer: [
    { command: 'pnpm --filter @engineering-platform/api exec tsx tests/browser-server.ts', url: 'http://127.0.0.1:4125/health/ready', timeout: 120_000 },
    { command: process.env.PLATFORM_PREVIEW_BUILT
      ? 'pnpm --filter @engineering-platform/web exec next start --hostname 127.0.0.1 --port 3125'
      : 'pnpm --filter @engineering-platform/web dev --hostname 127.0.0.1 --port 3125',
      url: 'http://127.0.0.1:3125', timeout: 180_000, env: { API_INTERNAL_URL: 'http://127.0.0.1:4125' } },
  ],
});
