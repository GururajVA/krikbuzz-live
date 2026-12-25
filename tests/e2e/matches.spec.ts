import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

test('the mobile scoreboard follows committed deliveries and reconnects from the visible score', async ({
  page,
  context,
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
    const cursors: number[] = [];
    page.on('websocket', (stream) => {
      const url = new URL(stream.url());
      if (url.pathname === '/ws') cursors.push(Number(url.searchParams.get('since')));
    });
    await page.goto('/');
    const scoreboard = page.getByRole('region', { name: 'Live scoreboard' });
    await expect(scoreboard).toBeVisible({ timeout: 12_000 });
    await expect(scoreboard.getByRole('table', { name: 'Batting' })).toBeVisible();
    await expect(scoreboard.getByRole('table', { name: 'Bowling' })).toBeVisible();
    const sequence = async () => Number(await scoreboard.getAttribute('data-sequence'));
    const first = await sequence();
    await expect.poll(sequence, { timeout: 8_000 }).toBeGreaterThan(first);

    await page.route('**/api/matches', (route) => route.fulfill({ status: 503 }));
    await context.setOffline(true);
    await expect(scoreboard.getByText('Offline · last known score')).toBeVisible();
    const last = await sequence();
    await expect(scoreboard.getByRole('table', { name: 'Batting' })).toBeVisible();
    await expect
      .poll(
        async () => {
          const response = await context.request.get('http://127.0.0.1:4100/api/matches');
          const matches = (await response.json()) as {
            matches: { id: string; latestBall: { seq: number } }[];
          };
          return matches.matches.find(({ id }) => id === 'demo')?.latestBall.seq ?? 0;
        },
        { timeout: 8_000 },
      )
      .toBeGreaterThan(last);
    await expect.poll(sequence).toBe(last);
    await context.setOffline(false);
    await expect.poll(() => cursors.at(-1)).toBe(last);
    await expect.poll(sequence, { timeout: 8_000 }).toBeGreaterThan(last);
    await expect(scoreboard.getByText('Offline · last known score')).toHaveCount(0);
  } finally {
    simulator.kill();
    await exit;
  }
});
