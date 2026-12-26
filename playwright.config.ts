import { createECDH } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

const apiOrigin = 'http://127.0.0.1:4100';
const webOrigin = 'http://127.0.0.1:3100';
// The lightweight Chromium shell cannot grant notification permission to service workers.
const channel = process.env.PLAYWRIGHT_CHANNEL ?? 'chromium';
const workers = process.env.CI ? 1 : undefined;
const testVapid = createECDH('prime256v1');
testVapid.generateKeys();
const privateBytes = testVapid.getPrivateKey();

export default defineConfig({
  testDir: 'tests/e2e',
  ...(workers === undefined ? {} : { workers }),
  use: {
    baseURL: webOrigin,
    channel,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    {
      name: 'desktop',
      testMatch: ['**/experience.spec.ts', '**/bonus.spec.ts'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 960 } },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @krikbuzz/api start',
      env: {
        NODE_ENV: 'development',
        HOST: '127.0.0.1',
        PORT: '4100',
        CORS_ORIGINS: webOrigin,
        VAPID_SUBJECT: 'mailto:notifications@example.test',
        VAPID_PUBLIC_KEY: testVapid.getPublicKey().toString('base64url'),
        VAPID_PRIVATE_KEY: Buffer.concat([
          Buffer.alloc(32 - privateBytes.length),
          privateBytes,
        ]).toString('base64url'),
        ...(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {}),
        ...(process.env.TEST_REDIS_URL ? { REDIS_URL: process.env.TEST_REDIS_URL } : {}),
      },
      url: `${apiOrigin}/api/readiness`,
      reuseExistingServer: false,
    },
    {
      command: 'pnpm --filter @krikbuzz/web exec next start --hostname 127.0.0.1 --port 3100',
      env: { API_ORIGIN: apiOrigin, PUBLIC_WS_ORIGIN: 'ws://127.0.0.1:4100' },
      url: webOrigin,
      reuseExistingServer: false,
    },
  ],
});
