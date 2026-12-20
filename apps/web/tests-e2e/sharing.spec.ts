import { expect, test } from '@playwright/test';
import { send } from './helpers/club-api';
import { goalAt, liveMatch } from './helpers/matches';

/**
 * What a scorer sends to the team's parents, and what the parents see when they open it. Runs in
 * the `editing` project as its fresh user, who sets each match up through the API.
 */

test.describe.configure({ timeout: 120_000 });

test('Share on the live page hands the match link to the phone’s share sheet', async ({
  page,
  baseURL,
}) => {
  const { api, matchId } = await liveMatch('Share Home', 'Share Away');
  await send(api, 'post', '/api/sync/events', { matchId, events: [goalAt(matchId, 'HOME', 3)] });

  // Stands in for the phone's share sheet, keeping what it was handed.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        (window as unknown as { shared: ShareData }).shared = data;
      },
    });
  });
  await page.goto(`/matches/${matchId}/live`);
  await expect(page.getByRole('status', { name: 'Score 1–0' })).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Share match' }).click();

  const shared = await (
    await page.waitForFunction(() => (window as unknown as { shared?: ShareData }).shared)
  ).jsonValue();
  expect(shared.url).toBe(`${baseURL}/m/${matchId}`);
  expect(shared.text).toBe('Share Home 1–0 Share Away, live now. Follow it on Bleachers:');
});

test('with no share sheet, Share copies the match link instead', async ({
  page,
  context,
  baseURL,
}) => {
  const { matchId } = await liveMatch('Copy Home', 'Copy Away');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  // A desktop browser without the Web Share API.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  });

  await page.goto(`/matches/${matchId}`);
  await page.getByRole('button', { name: 'Share', exact: true }).click({ timeout: 30_000 });
  await expect(page.getByRole('status').filter({ hasText: 'Link copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/m/${matchId}`);
});
