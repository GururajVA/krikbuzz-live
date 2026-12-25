import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('the auth bridge applies the API body-size limit', async ({ request }) => {
  const response = await request.post('/api/auth/signup', {
    data: { name: 'a'.repeat(32 * 1024) },
  });
  expect(response.status()).toBe(413);
  expect(await response.json()).toEqual({
    error: { code: 'BODY_TOO_LARGE', message: 'Request body is too large' },
  });
});

test('a guest signs up, reaches the guarded account page, logs out and signs in again', async ({
  page,
}) => {
  const email = `browser-${randomUUID()}@example.com`;
  const password = 'A browser test passphrase';

  await page.goto('/account');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('link', { name: 'Sign up' }).click();
  await page.getByLabel('Name').fill('Browser Fan');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await expect(page.getByText('Fan', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('incorrect passphrase');
  const rejected = page.waitForResponse('**/api/auth/login');
  await page.getByRole('button', { name: 'Log in' }).click();
  expect((await rejected).status()).toBe(401);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Invalid email or password.' }),
  ).toBeVisible();
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
});
