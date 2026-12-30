import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['apps/api/tests/*.test.ts'], testTimeout: 25_000, hookTimeout: 45_000 } });
