import { defineConfig, devices } from '@playwright/test';

const apiOrigin = 'http://127.0.0.1:4100';
const webOrigin = 'http://127.0.0.1:3100';
const channel = process.env.PLAYWRIGHT_CHANNEL;
const workers = process.env.CI ? 1 : undefined;

export default defineConfig({
  testDir: 'tests/e2e',
  ...(workers === undefined ? {} : { workers }),
  use: {
    baseURL: webOrigin,
    ...(channel ? { channel } : {}),
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    {
      name: 'desktop',
      testMatch: '**/experience.spec.ts',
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
