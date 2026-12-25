import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('the mobile scoreboard follows committed deliveries and recovers after a feed failure', async ({
  page,
}) => {
  const simulator = spawn(
    process.execPath,
    ['--env-file-if-exists=../../.env', 'dist/simulator.js'],
    {
      cwd: fileURLToPath(new URL('../../apps/api/', import.meta.url)),
      env: {
        ...process.env,
        LOG_LEVEL: 'error',
        ...(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {}),
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    },
  );
  const exit = once(simulator, 'exit');
  try {
    await page.goto('/');
    const scoreboard = page.getByRole('region', { name: 'Live scoreboard' });
    await expect(scoreboard).toBeVisible({ timeout: 12_000 });
    await expect(scoreboard.getByRole('table', { name: 'Batting' })).toBeVisible();
    await expect(scoreboard.getByRole('table', { name: 'Bowling' })).toBeVisible();
    const recent = scoreboard.getByRole('region', { name: 'Recent deliveries' });
    const deliveries = await recent.getByRole('listitem').allTextContents();
    await expect
      .poll(() => recent.getByRole('listitem').allTextContents(), { timeout: 8_000 })
      .not.toEqual(deliveries);

    await page.route('**/api/matches', (route) => route.fulfill({ status: 503 }));
    await expect(scoreboard.getByText('Score updates delayed')).toBeVisible();
    await expect(scoreboard.getByRole('table', { name: 'Batting' })).toBeVisible();
    await page.unroute('**/api/matches');
    await expect(scoreboard.getByText('Score updates delayed')).toHaveCount(0);
  } finally {
    simulator.kill();
    await exit;
  }
});
