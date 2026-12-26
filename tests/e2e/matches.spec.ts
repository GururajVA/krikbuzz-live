import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { startMatchProcess } from './match-process.js';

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
    const scorecard = page.getByRole('region', { name: 'Scorecard', exact: true });
    await expect(scoreboard).toBeVisible({ timeout: 12_000 });
    await expect(scorecard.getByRole('table', { name: 'Batting' })).toBeVisible();
    await expect(scorecard.getByRole('table', { name: 'Bowling' })).toBeVisible();
    const sequence = async () => Number(await scoreboard.getAttribute('data-sequence'));
    const first = await sequence();
    await expect.poll(sequence, { timeout: 8_000 }).toBeGreaterThan(first);

    await page.route('**/api/matches', (route) => route.fulfill({ status: 503 }));
    await context.setOffline(true);
    await expect(scoreboard.getByText('Offline · last known score')).toBeVisible();
    const last = await sequence();
    await expect(scorecard.getByRole('table', { name: 'Batting' })).toBeVisible();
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
  const eligibleOver = predictions.getByLabel('Eligible over');
  await expect(eligibleOver).toBeVisible();
  const windowId = await eligibleOver.inputValue();
  await predictions.getByRole('radio', { name: '6-10' }).check();
  const [submission] = await Promise.all([
    page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        new URL(request.url()).pathname === '/api/matches/demo/predictions',
    ),
    predictions.getByRole('button', { name: 'Predict', exact: true }).click(),
  ]);
  expect(await submission.headerValue('if-match')).toBe(`"${windowId}"`);
  expect(submission.postDataJSON()).toEqual({
    innings: expect.any(Number),
    over: expect.any(Number),
    bucket: '6-10',
  });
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
