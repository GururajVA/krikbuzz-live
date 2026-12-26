import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { provisionAdmin, startMatchProcess } from './match-process.js';

test('discovers a fixture and follows its real commentary, scorecard and Ask views', async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const stop = [startMatchProcess('simulator'), startMatchProcess('worker')];
  try {
    const sockets: string[] = [];
    page.on('websocket', (socket) => sockets.push(socket.url()));
    await page.goto('/matches');
    await page.getByRole('searchbox', { name: 'Find a match' }).fill('No such fixture');
    await expect(page.getByText('No matches fit that search.')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Find a match' }).fill('Harbour');
    await page
      .getByRole('link', { name: /Open match centre/ })
      .first()
      .click();
    const scoreboard = page.getByRole('region', { name: 'Live scoreboard' });
    await expect(scoreboard.getByText('Simulated live', { exact: true })).toBeVisible({
      timeout: 12_000,
    });
    await expect(
      page
        .getByRole('region', { name: 'Ball commentary' })
        .getByText('Scorecard commentary')
        .first(),
    ).toBeVisible({ timeout: 12_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth),
    );
    await page.screenshot({
      path: testInfo.outputPath('match-centre.png'),
      animations: 'disabled',
    });

    await page.locator('#scorecard').evaluate((element) => element.scrollIntoView());
    const jumpToScore = page.getByRole('button', { name: 'Score ↑' });
    await expect(jumpToScore).toBeVisible();
    await jumpToScore.click();
    await expect(jumpToScore).toHaveCount(0);

    const timeline = page.getByRole('region', { name: 'Ball commentary' });
    const viewport = timeline.getByLabel('Ball commentary timeline');
    const rows = viewport.locator('[data-delivery-seq]');
    await expect.poll(() => rows.count(), { timeout: 16_000 }).toBeGreaterThanOrEqual(5);
    await viewport.evaluate((node) => {
      node.style.maxHeight = '155px';
      node.scrollTop = 65;
    });
    const before = await rows.first().getAttribute('data-delivery-seq');
    const newDelivery = timeline.getByRole('button', { name: /new deliver/ });
    await expect(newDelivery).toBeVisible({ timeout: 9_000 });
    await expect(rows.first()).toHaveAttribute('data-delivery-seq', before!);
    await newDelivery.click();
    await expect(rows.first()).not.toHaveAttribute('data-delivery-seq', before!);
    const rendered = await rows.evaluateAll((items) =>
      items.map((item) => item.getAttribute('data-delivery-seq')),
    );
    expect(new Set(rendered).size).toBe(rendered.length);

    const nav = page.getByRole('navigation', { name: 'Match views' });
    const existingSocketCount = sockets.length;
    await nav.getByRole('link', { name: 'Scorecard' }).click();
    await expect(nav.getByRole('link', { name: 'Scorecard' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('table', { name: 'Batting' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Bowling' })).toBeVisible();
    await page.getByText('View over totals', { exact: true }).click();
    await expect(page.getByRole('table', { name: 'Over totals' })).toBeVisible();
    const activeInnings = page.getByRole('tab', { selected: true });
    await activeInnings.focus();
    await activeInnings.press('Home');
    await expect(page.getByRole('tab', { name: 'Innings 1' })).toBeFocused();

    await nav.getByRole('link', { name: 'Ask', exact: true }).click();
    const ask = page.getByRole('region', { name: 'Ask the Match' });
    await ask.getByLabel('Question about this match').fill('What is the current score?');
    await ask.getByRole('button', { name: 'Ask', exact: true }).click();
    await expect(ask.getByRole('status')).toContainText(/\d+\/\d+ in \d+\.\d+ overs/);
    await nav.getByRole('link', { name: 'Fan chat' }).click();
    await expect(
      page.getByRole('region', { name: 'Fan chat' }).getByText('to join the chat.'),
    ).toBeVisible();
    await nav.getByRole('link', { name: 'Predictions' }).click();
    await expect(page.getByLabel('Eligible over')).toBeVisible();
    await nav.getByRole('link', { name: 'Leaderboard' }).click();
    await expect(page.getByRole('heading', { name: 'Leaderboard' })).toBeVisible();
    expect(sockets.length).toBe(existingSocketCount);

    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth),
    );
    await expect(page.getByRole('region', { name: 'Live scoreboard' })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('match-centre-light.png'),
      animations: 'disabled',
    });
  } finally {
    await Promise.all(stop.map((close) => close()));
  }
});

test('verifies admin identity and submits a real simulator command', async ({ page, request }) => {
  const email = `operator-${randomUUID()}@example.com`;
  const password = 'A unique operator test passphrase';
  await provisionAdmin(email, password);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Admin sign-in required' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request due delivery' })).toHaveCount(0);
  const signup = await request.post('/api/auth/signup', {
    data: { name: 'Fan test', email: `fan-${randomUUID()}@example.com`, password },
  });
  expect(signup.status()).toBe(201);
  const { token } = (await signup.json()) as { token: string };
  expect(
    (
      await request.post('/api/matches/demo/simulate', {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).status(),
  ).toBe(403);

  await page.getByRole('link', { name: 'Log in' }).last().click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Prediction history' })).toBeVisible();
  await page.getByRole('link', { name: 'Open admin dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Match simulator' })).toBeVisible();
  const response = page.waitForResponse('**/api/matches/demo/simulate');
  await page.getByRole('button', { name: 'Request due delivery' }).click();
  expect((await response).status()).toBe(200);
  await expect(page.getByText(/Delivery \d+ committed|No delivery was due/)).toBeVisible();
});
