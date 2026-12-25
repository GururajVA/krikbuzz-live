import { expect, test } from '@playwright/test';

test('the mobile match centre reaches the actual API through its health bridge', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Match centre' })).toBeVisible();
  await expect(page.getByText('API reachable')).toBeVisible();
});

test('the match centre reports a failed connection and can recover on retry', async ({ page }) => {
  await page.route('**/api/health', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByText('API unavailable')).toBeVisible();
  await page.unroute('**/api/health');
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByText('API reachable')).toBeVisible();
});
