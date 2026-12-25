import { defineConfig, devices } from '@playwright/test';

const apiOrigin = 'http://127.0.0.1:4000';
const webOrigin = 'http://127.0.0.1:3000';
const channel = process.env.PLAYWRIGHT_CHANNEL;
const workers = process.env.CI ? 1 : undefined;

export default defineConfig({
  testDir: 'tests/e2e',
  ...(workers === undefined ? {} : { workers }),
  use: {
    ...devices['Pixel 7'],
    baseURL: webOrigin,
    ...(channel ? { channel } : {}),
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'pnpm --filter @krikbuzz/api start',
      env: { NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '4000' },
      url: `${apiOrigin}/api/readiness`,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter @krikbuzz/web start',
      env: { API_ORIGIN: apiOrigin },
      url: webOrigin,
      reuseExistingServer: !process.env.CI,
    },
  ],
});
