import { defineConfig, devices } from '@playwright/test';

const webPort = process.env.PLATFORM_TEST_WEB_PORT ?? '3125';
const apiPort = process.env.PLATFORM_TEST_API_PORT ?? '4125';
const webOrigin = 'http://127.0.0.1:' + webPort;
const apiOrigin = 'http://127.0.0.1:' + apiPort;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: { ...devices['Desktop Chrome'], baseURL: webOrigin, channel: process.env.PLATFORM_BROWSER_CHANNEL || undefined,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] } },
  webServer: [
    { command: 'pnpm --filter @engineering-platform/api exec tsx tests/browser-server.ts', url: apiOrigin + '/health/ready',
      timeout: 120_000, env: { PLATFORM_TEST_WEB_PORT: webPort, PLATFORM_TEST_API_PORT: apiPort } },
    { command: process.env.PLATFORM_PREVIEW_BUILT
      ? 'pnpm --filter @engineering-platform/web exec next start --hostname 127.0.0.1 --port ' + webPort
      : 'pnpm --filter @engineering-platform/web dev --hostname 127.0.0.1 --port ' + webPort,
      url: webOrigin, timeout: 180_000, env: { API_INTERNAL_URL: apiOrigin } },
  ],
});
