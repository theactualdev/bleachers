import { type BrowserContext, type Page, expect, test } from '@playwright/test';
import { send } from './helpers/club-api';
import { goalAt, liveMatch } from './helpers/matches';

/**
 * The app opened again mid-match with no signal, or a poor one. Phones do it unasked: switch to the
 * camera for a minute and the page may have to start from nothing when the scorer comes back.
 */

test.describe.configure({ timeout: 120_000 });

// A request still on its way through a test's own route would otherwise fail the whole run.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const score = (page: Page, home: number, away: number) =>
  page.getByRole('status', { name: `Score ${home}–${away}` });

/** A goal for the first player listed, or for the team, with nobody credited for the assist. */
async function scoreGoal(page: Page, by: string | RegExp = /Ade Bello$/) {
  await page.getByRole('button', { name: by }).first().click();
  await page.getByRole('button', { name: 'Goal', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
}

/** Opens a match the way a scorer does, from the home page, and waits until the phone has it. */
async function openFromHome(page: Page, matchId: string) {
  await page.goto('/');
  await page.locator(`a[href="/matches/${matchId}/live"]`).click({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: /Ade Bello$/ })).toBeVisible({ timeout: 60_000 });
  // The page itself is put away quietly, a moment after it opens.
  await expect
    .poll(() => page.evaluate(async () => !!(await caches.match(location.href))), {
      timeout: 15_000,
    })
    .toBe(true);
}

/** Bars showing, but nothing from the API or the sign-in server gets through. */
async function weakSignal(context: BrowserContext) {
  await context.route(/:4000\/|supabase\.co\//, (route) => route.abort());
}

const eventsOf = (api: Parameters<typeof send>[0], matchId: string) =>
  send<{ type: string }[]>(api, 'get', `/api/matches/${matchId}/events`);

test('a scorer carries on after the app starts again with no signal', async ({ page, context }) => {
  const { api, matchId } = await liveMatch('Reload Home', 'Reload Away', {
    homePlayers: ['Ade Bello'],
  });
  await send(api, 'post', '/api/sync/events', { matchId, events: [goalAt(matchId, 'AWAY', 1)] });
  await openFromHome(page, matchId);
  await expect(score(page, 0, 1)).toBeVisible();

  await context.setOffline(true);
  await scoreGoal(page);
  await expect(score(page, 1, 1)).toBeVisible();

  await page.reload();
  // Both goals: the one that was on the server, and the one still waiting to go.
  await expect(score(page, 1, 1)).toBeVisible({ timeout: 10_000 });
  await scoreGoal(page);
  await expect(score(page, 2, 1)).toBeVisible();
  await page.getByRole('button', { name: 'Pause match' }).click();
  await expect(page.getByRole('button', { name: 'Resume match' })).toBeVisible();

  await context.setOffline(false);
  await expect(async () => {
    expect(await eventsOf(api, matchId)).toHaveLength(3);
    const match = await send<{ status: string }>(api, 'get', `/api/matches/${matchId}`);
    expect(match.status).toBe('PAUSED');
  }).toPass({ timeout: 45_000 });
});

test('a sign-in that ran out during the match doesn’t lock the scorer out', async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const { api, matchId } = await liveMatch('Expired Home', 'Expired Away', {
    homePlayers: ['Ade Bello'],
  });
  await openFromHome(page, matchId);

  await context.setOffline(true);
  // Sign-ins last an hour. Renewing one needs signal.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!;
    const session = JSON.parse(localStorage.getItem(key)!) as { expires_at: number };
    session.expires_at = Math.floor(Date.now() / 1000) - 60;
    localStorage.setItem(key, JSON.stringify(session));
  });
  await page.reload();
  await expect(score(page, 0, 0)).toBeVisible({ timeout: 10_000 });
  await scoreGoal(page);
  // Longer than the sign-in library keeps trying before it gives up.
  await page.waitForTimeout(32_000);
  await expect(score(page, 1, 0)).toBeVisible({ timeout: 1 });
  await expect(page).toHaveURL(new RegExp(`/matches/${matchId}/live$`));

  await context.setOffline(false);
  // Having failed for a while, the library waits a minute before it tries to renew again.
  await expect(async () => expect(await eventsOf(api, matchId)).toHaveLength(1)).toPass({
    timeout: 100_000,
  });
});

test('a poor signal that comes and goes never takes the scoring away', async ({
  page,
  context,
}) => {
  const { matchId } = await liveMatch('Weak Home', 'Weak Away', { homePlayers: ['Ade Bello'] });
  await openFromHome(page, matchId);
  await weakSignal(context);

  // The phone thinks it's back, so the app asks for everything again and gets none of it.
  await page.waitForTimeout(11_000);
  await context.setOffline(true);
  await context.setOffline(false);
  await page.waitForTimeout(4_000);
  await expect(page.getByText("Couldn't load your account")).toHaveCount(0);
  await scoreGoal(page);
  await expect(score(page, 1, 0)).toBeVisible();

  await page.reload();
  await expect(score(page, 1, 0)).toBeVisible({ timeout: 15_000 });
  // Long enough for every request to have failed for good.
  await page.waitForTimeout(4_000);
  await scoreGoal(page);
  await expect(score(page, 2, 0)).toBeVisible();
});

test('opened from its icon with no signal, the app still finds the match', async ({
  page,
  context,
}) => {
  const { matchId } = await liveMatch('Icon Home', 'Icon Away', { homePlayers: ['Ade Bello'] });
  await openFromHome(page, matchId);
  const errors: string[] = [];
  context.on('weberror', (e) => errors.push(e.error().message));
  await context.setOffline(true);

  await page.goto('/');
  await expect(page.getByText(/^Offline/)).toBeVisible();
  await page.locator(`a[href="/matches/${matchId}/live"]`).click({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /Ade Bello$/ })).toBeVisible({ timeout: 15_000 });
  await scoreGoal(page);
  await expect(score(page, 1, 0)).toBeVisible();
  expect(errors).toEqual([]);
});

test('a goal the server has, but the phone never heard back about, is still there', async ({
  page,
  context,
}) => {
  const { api, matchId } = await liveMatch('Heard Home', 'Heard Away', {
    homePlayers: ['Ade Bello'],
  });
  await openFromHome(page, matchId);
  // The goal goes up. The list it would have come back in doesn't.
  await context.route(/\/api\/matches\/[^/]+\/events/, (route) => route.abort());
  await scoreGoal(page);
  await expect(async () => expect(await eventsOf(api, matchId)).toHaveLength(1)).toPass({
    timeout: 30_000,
  });
  await expect(page.getByText(/queued/)).toHaveCount(0, { timeout: 15_000 });

  await context.setOffline(true);
  await page.reload();
  // Missing, it would be scored a second time.
  await expect(score(page, 1, 0)).toBeVisible({ timeout: 10_000 });
});

test('signing out leaves nothing of the club on the phone', async ({ page }) => {
  const { matchId } = await liveMatch('Left Home', 'Left Away', { homePlayers: ['Ade Bello'] });
  await openFromHome(page, matchId);
  // Really signing out would end this user's session for every other test.
  await page.route(/\/auth\/v1\/logout/, (route) =>
    route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } }),
  );
  // An answer about this account, asked for just before and back just after.
  let answer = () => {};
  const signedOut = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/api\/me$/, async (route) => {
    const response = await route.fetch();
    await signedOut;
    await route.fulfill({ response });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign out' }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/(login|waitlist)$/, { timeout: 30_000 });
  answer();
  await page.waitForTimeout(1_000);

  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const open = indexedDB.open('bleachers-kept');
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        const kept = await new Promise<unknown[]>((resolve) => {
          const all = db.transaction('answers').objectStore('answers').getAll();
          all.onsuccess = () => resolve(all.result);
        });
        db.close();
        const club = JSON.parse(localStorage.getItem('bleachers-org') ?? '{}') as {
          state?: { activeOrgId: string | null };
        };
        return { kept: kept.length, club: club.state?.activeOrgId ?? null };
      }),
    )
    .toEqual({ kept: 0, club: null });
});
