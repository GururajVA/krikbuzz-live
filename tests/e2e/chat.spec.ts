import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('mobile fan chat renders markup literally, pages older messages and posts with authentication', async ({
  page,
}) => {
  const payload =
    '<img src=x onerror="window.chatInjected=true"><script>window.chatInjected=true</script>';
  const createdAt = '2026-12-25T12:00:00.000Z';
  const example = { matchId: 'demo', seq: 2, authorName: 'Test Fan', text: payload, createdAt };
  await page.route('**/api/matches/demo/chat*', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      expect(request.headers().authorization).toMatch(/^Bearer /);
      expect(request.headers()['idempotency-key']).toMatch(/^[a-f0-9-]{36}$/);
      expect(request.postDataJSON()).toEqual({ text: 'Kya shot tha!' });
      await route.fulfill({
        status: 201,
        json: { message: { ...example, seq: 3, text: 'Kya shot tha!' } },
      });
    } else if (new URL(request.url()).searchParams.get('before') === '2') {
      await route.fulfill({
        json: { messages: [{ ...example, seq: 1, text: 'First ball!' }], nextBefore: null },
      });
    } else {
      await route.fulfill({ json: { messages: [example], nextBefore: 2 } });
    }
  });

  await page.goto('/signup');
  await page.getByLabel('Name').fill('Chat Test Fan');
  await page.getByLabel('Email').fill(`chat-${randomUUID()}@example.com`);
  await page.getByLabel('Password').fill('A mobile chat test passphrase');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible();
  await page.getByRole('link', { name: 'Krikbuzz Live' }).click();
  const chat = page.getByRole('region', { name: 'Fan chat' });
  await expect(chat.getByText(payload, { exact: true })).toBeVisible();
  await expect(chat.getByText('Test Fan')).toBeVisible();
  await expect(chat.locator('time')).toHaveAttribute('datetime', createdAt);
  await expect(chat.locator('img, script')).toHaveCount(0);
  expect(await page.evaluate(() => 'chatInjected' in window)).toBe(false);
  await chat.getByRole('button', { name: 'Load older messages' }).click();
  await expect(chat.getByText('First ball!')).toBeVisible();
  await chat.getByLabel('Message', { exact: true }).fill('Kya shot tha!');
  await chat.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(chat.getByText('Message posted.')).toBeVisible();
  await expect(chat.getByText('Kya shot tha!')).toHaveCount(1);
});
