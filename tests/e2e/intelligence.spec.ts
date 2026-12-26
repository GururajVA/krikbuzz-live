import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('mobile intelligence distinguishes factual fallback, displays exactly three highlights and asks with the exact body', async ({
  page,
}) => {
  const actualMatch = await page.request.get('http://127.0.0.1:4100/api/matches');
  const list = (await actualMatch.json()) as { matches: { id: string; cycleId: string }[] };
  const identity = {
    matchId: 'demo',
    cycleId: list.matches.find(({ id }) => id === 'demo')!.cycleId,
    inningsId: randomUUID(),
    seq: 1,
  };
  await page.route('**/api/matches/demo/intelligence', (route) =>
    route.fulfill({
      json: {
        updates: [
          { ...identity, type: 'commentary', revision: 1, source: 'fallback', text: 'Dot ball.' },
          {
            ...identity,
            type: 'innings_summary',
            revision: 2,
            source: 'generated',
            innings: 1,
            highlights: ['Total: 120.', 'Three sixes.', 'Four extras.'],
          },
        ],
      },
    }),
  );
  await page.route('**/api/matches/demo/ask', (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({ question: 'Who is the top scorer?' });
    return route.fulfill({ json: { answer: 'Top scorer: Example Batter, 24 runs off 12 balls.' } });
  });
  await page.goto('/');
  const ask = page.getByRole('region', { name: 'Ask the Match' });
  await ask.getByRole('button', { name: 'Top scorer?' }).click();
  await ask.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(ask.getByRole('status')).toHaveText(
    'Top scorer: Example Batter, 24 runs off 12 balls.',
  );
  const summary = page.getByRole('region', { name: 'Innings highlights' });
  await expect(summary.getByText('AI highlights')).toBeVisible();
  await expect(summary.locator('li > ul > li')).toHaveCount(3);
  await expect(
    page.getByRole('region', { name: 'Ball commentary' }).getByText('Scorecard commentary'),
  ).toBeVisible();
});
