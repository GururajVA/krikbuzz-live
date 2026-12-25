import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

function startMatchProcess(role: 'simulator' | 'relay') {
  const child = spawn(process.execPath, ['--env-file-if-exists=../../.env', `dist/${role}.js`], {
    cwd: fileURLToPath(new URL('../../apps/api/', import.meta.url)),
    env: {
      ...process.env,
      LOG_LEVEL: 'error',
      ...(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {}),
      ...(process.env.TEST_REDIS_URL ? { REDIS_URL: process.env.TEST_REDIS_URL } : {}),
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const exit = once(child, 'exit');
  return async () => {
    child.kill();
    await exit;
  };
}

test('the mobile scoreboard follows committed deliveries and reconnects from the visible score', async ({
  page,
  context,
}) => {
  const stopSimulator = startMatchProcess('simulator');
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
    await stopSimulator();
  }
});

test('a mobile fan submits a prediction and sees their live leaderboard result', async ({
  page,
}) => {
  test.setTimeout(50_000);
  const suffix = randomUUID().slice(0, 8);
  const name = `Match Fan ${suffix}`;
  await page.goto('/signup');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(`match-${suffix}@example.com`);
  await page.getByLabel('Password').fill('A new fan account password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await page.getByRole('link', { name: 'Krikbuzz Live' }).click();
  const predictions = page.getByRole('region', { name: 'Over predictions' });
  await expect(predictions.getByLabel('Eligible over')).toBeVisible();
  await predictions.getByRole('radio', { name: '6-10' }).check();
  await predictions.getByRole('button', { name: 'Predict', exact: true }).click();
  await expect(predictions.getByText('Prediction accepted.')).toBeVisible();

  const stop = [startMatchProcess('relay'), startMatchProcess('simulator')];
  try {
    const board = page.getByRole('region', { name: 'Leaderboard' });
    await expect(board.getByRole('row', { name: new RegExp(name) })).toBeVisible({
      timeout: 36_000,
    });
    await expect(board.getByRole('row', { name: new RegExp(name) })).toContainText(/0\/1|1\/1/);
  } finally {
    await Promise.all(stop.map((close) => close()));
  }
});
