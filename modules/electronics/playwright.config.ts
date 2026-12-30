import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  workers: 2,
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:4178',
    channel: process.env.ELECTRONICS_BROWSER_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: process.env.ELECTRONICS_PREVIEW_BUILT === '1'
      ? 'pnpm exec next start --hostname 127.0.0.1 --port 4178'
      : 'pnpm exec next dev --webpack --hostname 127.0.0.1 --port 4178',
    url: 'http://127.0.0.1:4178',
    env: { NEXT_TELEMETRY_DISABLED: '1' },
    timeout: 120000,
  },
});
