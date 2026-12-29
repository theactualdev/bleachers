import { type Locator, type Page, expect, test } from '@playwright/test';
import { VIEWER_STATE, clubApi, registerTeam, send } from './helpers/club-api';
import { cutShort, goalAt, liveMatch } from './helpers/matches';

/**
 * The live page in the cases the wizard's end-to-end run doesn't reach: removing an event with no
 * signal on the touchline, or from early in a long match, and a club viewer following along.
 * Runs in the `editing` project as its fresh user; each test sets up its own match through the API.
 */

test.describe.configure({ timeout: 120_000 });

// A request still on its way through a test's own route would otherwise fail the whole run.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

interface EventRow {
  id: string;
  voided: boolean;
}

/** Stands in for the phone's own say over its screen: how many things are holding it on. */
async function watchScreen(page: Page) {
  await page.addInitScript(() => {
    let held = 0;
    Object.assign(window, { screenHeld: () => held });
    const request = async () => {
      held += 1;
      const lock = {
        released: false,
        release: async () => {
          if (!lock.released) held -= 1;
          lock.released = true;
        },
      };
      return lock;
    };
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  });
  return () =>
    page.evaluate(() => (window as unknown as { screenHeld: () => number }).screenHeld());
}

test('a goal removed with no signal is removed on the server once back online', async ({
  page,
  context,
}) => {
  const { api, matchId } = await liveMatch();
  const goal = goalAt(matchId, 'HOME', 3);
  await send(api, 'post', '/api/sync/events', { matchId, events: [goal] });

  await page.goto(`/matches/${matchId}/live`);
  await expect(page.getByRole('status', { name: 'Score 1–0' })).toBeVisible({ timeout: 30_000 });

  await context.setOffline(true);
  await page.getByRole('button', { name: /^Remove Goal/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible();
  // Held until the removal is safely queued: reconnecting any sooner can let an in-flight
  // request through and hide whether an offline removal survives at all.
  await expect(page.getByText('Offline — 1 change queued')).toBeVisible();

  await context.setOffline(false);
  await expect(async () => {
    const events = await send<EventRow[]>(
      api,
      'get',
      `/api/matches/${matchId}/events?includeVoided=true`,
    );
    expect(events.find((e) => e.id === goal.id)?.voided).toBe(true);
  }).toPass({ timeout: 45_000 });

  // And it stays removed for anyone who loads the match afresh.
  await page.reload();
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible({ timeout: 30_000 });
});

test('an early event in a long match can still be reached and removed', async ({ page }) => {
  const { api, matchId } = await liveMatch();
  await send(api, 'post', '/api/sync/events', { matchId, events: [goalAt(matchId, 'AWAY', 1)] });
  const later = Array.from({ length: 24 }, (_, i) => goalAt(matchId, 'HOME', 10 + i));
  await send(api, 'post', '/api/sync/events', { matchId, events: later });

  await page.goto(`/matches/${matchId}/live`);
  await expect(page.getByRole('status', { name: 'Score 24–1' })).toBeVisible({ timeout: 30_000 });
  const early = page.getByRole('button', { name: "Remove Goal · 1'", exact: true });
  await expect(early).toHaveCount(0);

  await page.getByRole('button', { name: 'Show all 25 events' }).click();
  await early.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Score 24–0' })).toBeVisible();
});

test('a club viewer can follow a live match but not change it', async ({ browser }) => {
  const { api, matchId } = await liveMatch();
  await send(api, 'post', '/api/sync/events', { matchId, events: [goalAt(matchId, 'HOME', 3)] });
  const invite = await send<{ token: string }>(api, 'post', `/api/orgs/${api.orgId}/invites`, {
    role: 'VIEWER',
  });
  const viewer = await clubApi(VIEWER_STATE);
  await send(viewer, 'post', `/api/invites/${invite.token}/accept`);

  const context = await browser.newContext({ storageState: VIEWER_STATE });
  // Looking at the club they were invited into, not their own (the club switcher's choice).
  await context.addInitScript((orgId) => {
    localStorage.setItem(
      'bleachers-org',
      JSON.stringify({ state: { activeOrgId: orgId, memberships: [] }, version: 0 }),
    );
  }, api.orgId);
  const page = await context.newPage();
  const held = await watchScreen(page);

  await page.goto(`/matches/${matchId}`);
  await page.getByRole('link', { name: 'Follow live' }).click({ timeout: 30_000 });
  await page.waitForURL(`**/matches/${matchId}/live`, { timeout: 60_000 });
  await expect(page.getByRole('status', { name: 'Score 1–0' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Only the club’s scorers can record events')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Remove Goal/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Team event' }).first()).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Pause match' })).toBeDisabled();
  expect(await held()).toBe(0);
  await context.close();
});

test('the screen stays on while the match is being played, and not otherwise', async ({ page }) => {
  const { matchId } = await liveMatch();
  const held = await watchScreen(page);
  await page.goto(`/matches/${matchId}/live`);
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible({ timeout: 30_000 });
  await expect.poll(held).toBe(1);

  // A stoppage is still the match: the scorer is waiting to start the clock again.
  await page.getByRole('button', { name: 'Pause match' }).click();
  await expect(page.getByRole('button', { name: 'Resume match' })).toBeVisible();
  expect(await held()).toBe(1);

  // Labelled two-taps: drive both taps as one retried unit (see wizard.spec).
  const twice = (first: string, then: string) =>
    expect(async () => {
      await page.getByRole('button', { name: first, exact: true }).click({ timeout: 2_000 });
      await page.getByRole('button', { name: then }).click({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  await twice('Half time', 'Confirm half time');
  await expect.poll(held).toBe(0);

  await page.getByRole('button', { name: 'Kick off the second half' }).click();
  await expect.poll(held).toBe(1);

  await twice('Full time', 'Confirm FT');
  await page.waitForURL(`**/matches/${matchId}`, { timeout: 30_000 });
  expect(await held()).toBe(0);
});

interface MatchRow {
  status: string;
  currentPeriod: number;
  pausedElapsedMs: number;
  periodStartedAt: string | null;
}

test('half time and the second half’s kick-off, made with no signal, reach the server', async ({
  page,
  context,
}) => {
  // An under-12 match: 25-minute halves.
  const { api, matchId } = await liveMatch('U12 Home', 'U12 Away', { periodLengthMs: 25 * 60_000 });
  // Scored 1:30 into the first half's added time.
  const late = { ...goalAt(matchId, 'HOME', 1), clockMs: 26 * 60_000 + 30_000 };
  await send(api, 'post', '/api/sync/events', { matchId, events: [late] });

  await page.goto(`/matches/${matchId}/live`);
  await expect(page.getByRole('button', { name: "Remove Goal · 25+2'", exact: true })).toBeVisible({
    timeout: 30_000,
  });

  await context.setOffline(true);
  // A labelled two-tap, like full time: drive both taps as one retried unit (see wizard.spec).
  await expect(async () => {
    await page.getByRole('button', { name: 'Half time', exact: true }).click({ timeout: 2_000 });
    await page.getByRole('button', { name: 'Confirm half time' }).click({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  // The clock stops where the second half starts, whatever stoppage was played.
  await expect(page.getByText('Half time · 25:00')).toBeVisible();
  await expect(page.getByText('Offline — 1 change queued')).toBeVisible();

  await page.getByRole('button', { name: 'Kick off the second half' }).click();
  await expect(page.getByText(/^Half 2 · 25:0\d$/)).toBeVisible();
  await expect(page.getByText('Offline — 2 changes queued')).toBeVisible();

  await context.setOffline(false);
  await expect(async () => {
    const m = await send<MatchRow>(api, 'get', `/api/matches/${matchId}`);
    expect(m).toMatchObject({ status: 'LIVE', currentPeriod: 2, pausedElapsedMs: 25 * 60_000 });
    expect(m.periodStartedAt).not.toBeNull();
  }).toPass({ timeout: 45_000 });
});

test('abandoning asks in words first, and Keep playing calls it off', async ({ page }) => {
  const { api, matchId } = await liveMatch('Abandon Home', 'Abandon Away');
  await page.goto(`/matches/${matchId}/live`);

  await page.getByRole('button', { name: 'Abandon match' }).click({ timeout: 60_000 });
  const ask = page.getByRole('alertdialog', { name: 'Abandon this match?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep playing' }).click();
  await expect(ask).toBeHidden();
  expect((await send<{ status: string }>(api, 'get', `/api/matches/${matchId}`)).status).toBe(
    'LIVE',
  );

  await page.getByRole('button', { name: 'Abandon match' }).click();
  await page.getByRole('button', { name: 'Abandon the match' }).click();
  await expect(page).toHaveURL(new RegExp(`/matches/${matchId}$`), { timeout: 60_000 });
  await expect(async () => {
    const m = await send<{ status: string }>(api, 'get', `/api/matches/${matchId}`);
    expect(m.status).toBe('ABANDONED');
  }).toPass({ timeout: 30_000 });
});

test('the match page says when names or the score could not load, and Retry fetches them', async ({
  page,
}) => {
  const { api, team: home, roster } = await registerTeam('Retry Home', [{ name: 'Ada Retry' }]);
  const { team: away } = await registerTeam('Retry Away', []);
  const match = await send<{ id: string }>(api, 'post', '/api/matches', {
    sport: 'FOOTBALL',
    homeTeamId: home.id,
    awayTeamId: away.id,
    statTier: 'BASIC',
    startNow: true,
  });
  await send(api, 'post', '/api/sync/events', {
    matchId: match.id,
    events: [{ ...goalAt(match.id, 'HOME', 4), playerId: roster[0]!.playerId }],
  });

  // No names: say so, rather than calling everyone "Player".
  const players = /\/api\/players(\?.*)?$/;
  await page.route(players, (r) => r.abort());
  await page.goto(`/matches/${match.id}`);
  await expect(page.getByText('Couldn’t load player names')).toBeVisible({ timeout: 60_000 });
  await page.unroute(players);
  await page.getByRole('button', { name: 'Retry player names' }).click();
  await expect(page.getByRole('link', { name: 'Ada Retry' }).first()).toBeVisible();

  // No stats: say so, rather than showing 0–0.
  const stats = new RegExp(`/api/matches/${match.id}/stats`);
  await page.route(stats, (r) => r.abort());
  await page.reload();
  await expect(page.getByText('Couldn’t load the score')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toHaveCount(0);
  await page.unroute(stats);
  await page.getByRole('button', { name: 'Retry the score' }).click();
  await expect(page.getByRole('status', { name: 'Score 1–0' })).toBeVisible();
});

test('an owner deletes a match started by mistake, from the live screen', async ({ page }) => {
  const tag = Date.now().toString(36).slice(-5);
  const { api, matchId } = await liveMatch(`Mistake Home ${tag}`, `Mistake Away ${tag}`);
  await page.goto('/');
  const card = page.locator(`a[href="/matches/${matchId}/live"]`);
  await card.click({ timeout: 60_000 });

  await page.getByRole('button', { name: 'Abandon match' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Delete it instead' }).click();
  const ask = page.getByRole('dialog', { name: 'Delete this match?' });
  await expect(ask).toContainText(`Mistake Home ${tag} v Mistake Away ${tag}`);
  await expect(ask).toContainText('Nothing has been recorded in it.');
  // A stray Enter must not delete anything.
  await expect(ask.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await ask.getByRole('button', { name: 'Delete', exact: true }).click();

  await expect(page).toHaveURL(/localhost:3000\/$/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Bleachers' })).toBeVisible();
  await expect(card).toHaveCount(0);
  const left = await send<{ id: string }[]>(api, 'get', '/api/matches');
  expect(left.map((m) => m.id)).not.toContain(matchId);
});

test('a scorer whose match is deleted is told, and nothing is left waiting to upload', async ({
  page,
  context,
}) => {
  const { api, matchId } = await liveMatch('Gone Home', 'Gone Away');
  await page.goto(`/matches/${matchId}/live`);
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible({ timeout: 30_000 });

  // A goal scored with no signal, while an owner deletes the match elsewhere.
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Team event' }).first().click();
  await page.getByRole('button', { name: 'Goal', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(page.getByText('Offline — 1 change queued')).toBeVisible();
  await send(api, 'delete', `/api/matches/${matchId}`);

  await context.setOffline(false);
  await expect(page.getByText('This match was deleted')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText(/change(s)? queued|queued change/)).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to your matches' }).click();
  await expect(page).toHaveURL(/localhost:3000\/$/, { timeout: 60_000 });
});

test('a scorer can edit and abandon a match, but isn’t offered deleting it', async ({ page }) => {
  const { matchId } = await liveMatch('Scorer Home', 'Scorer Away');
  // The same club, with this user as one of its scorers. The API's own refusal is tested there.
  await page.route(/\/api\/me$/, async (route) => {
    const response = await route.fetch();
    const me = (await response.json()) as { memberships: object[] };
    const memberships = me.memberships.map((m) => ({ ...m, role: 'SCORER' }));
    await route.fulfill({ response, json: { ...me, memberships } });
  });

  await page.goto(`/matches/${matchId}/live`);
  await page.getByRole('button', { name: 'Abandon match' }).click({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Abandon the match' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete it instead' })).toHaveCount(0);

  await page.goto(`/matches/${matchId}`);
  await page.getByRole('button', { name: 'Edit details' }).click({ timeout: 60_000 });
  const sheet = page.getByRole('dialog', { name: 'Match details' });
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Delete match' })).toHaveCount(0);
});

/** Whether anything inside sticks out past its sides, decoration aside. */
const spills = (box: Locator) =>
  box.evaluate((el) => {
    const { left, right } = el.getBoundingClientRect();
    return [...el.querySelectorAll('*:not([aria-hidden])')].some((child) => {
      const c = child.getBoundingClientRect();
      return c.width > 0 && (c.left < left - 0.5 || c.right > right + 0.5);
    });
  });

test('the live screen fits a small phone, long team names and all', async ({ page }) => {
  const { matchId } = await liveMatch('Union Athletic', 'Manchester Road Juniors');
  await page.goto(`/matches/${matchId}/live`);
  const score = page.getByRole('status', { name: 'Score 0–0' });
  await expect(score).toBeVisible({ timeout: 60_000 });

  for (const width of [375, 360]) {
    await page.setViewportSize({ width, height: 720 });
    expect(await spills(score.locator('xpath=..')), `scoreboard at ${width}`).toBe(false);
    const bar = page.getByRole('button', { name: 'Undo' }).locator('xpath=../..');
    expect(await spills(bar), `top bar at ${width}`).toBe(false);
    // Its longest: waiting for the second tap.
    await page.getByRole('button', { name: 'Full time' }).click();
    await expect(page.getByRole('button', { name: 'Confirm FT' })).toBeVisible();
    expect(await spills(bar), `top bar at ${width}, confirming full time`).toBe(false);
    await expect(page.getByRole('button', { name: 'Full time' })).toBeVisible({ timeout: 10_000 });
    for (const name of ['Union Athletic', 'Manchester Road Juniors']) {
      expect(await cutShort(score.locator('xpath=..').getByText(name)), name).toBe(false);
    }
    // The score is the biggest thing on the screen, not body text.
    const size = await score.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThan(40);
  }

  await page.goto(`/m/${matchId}`);
  const board = page.locator('.text-score').locator('xpath=..');
  await expect(board).toBeVisible({ timeout: 60_000 });
  expect(await spills(board)).toBe(false);
  expect(await cutShort(board.getByText('Manchester Road Juniors'))).toBe(false);
});

test('with no signal, a phone can still reach every control on the live screen', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 375, height: 720 });
  const { matchId } = await liveMatch('Dark Home', 'Dark Away', { homePlayers: ['Ade Bello'] });
  await page.goto(`/matches/${matchId}/live`);
  await page.getByRole('button', { name: /Ade Bello$/ }).click({ timeout: 60_000 });
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Goal', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(page.getByText('Offline — 1 change queued')).toBeVisible();

  // A trial click goes as far as checking that nothing else would take the tap.
  for (const name of ['Pause match', 'Full time', 'Abandon match']) {
    await page.getByRole('button', { name }).click({ trial: true, timeout: 5000 });
  }
  await page.getByRole('button', { name: 'Undo' }).click({ timeout: 5000 });
  await expect(page.getByText("Removed Goal · Ade Bello · 1'")).toBeVisible();
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible();
});

test('events that reached the server together still list newest first', async ({ page }) => {
  const { api, matchId } = await liveMatch('Order Home', 'Order Away');
  const events = [3, 9, 20].map((minute) => goalAt(matchId, 'HOME', minute));
  await send(api, 'post', '/api/sync/events', { matchId, events });
  await page.goto(`/matches/${matchId}/live`);
  const rows = page.getByRole('button', { name: /^Remove Goal/ });
  await expect(rows).toHaveCount(3, { timeout: 60_000 });
  expect(await rows.allInnerTexts()).toEqual([
    expect.stringMatching(/^20'/),
    expect.stringMatching(/^9'/),
    expect.stringMatching(/^3'/),
  ]);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText("Removed Goal · 20'")).toBeVisible();
});

test('a goal and its assist are one line everywhere, and come off together', async ({ page }) => {
  const { api, matchId } = await liveMatch('Pair Home', 'Pair Away', {
    homePlayers: ['Ade Bello', 'Chidi Okafor'],
  });
  await page.goto(`/matches/${matchId}/live`);
  const score = async () => {
    await page.getByRole('button', { name: /Ade Bello$/ }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Goal', exact: true }).click();
    const who = page.getByRole('dialog', { name: 'Who assisted?' });
    await who.getByRole('button', { name: /Chidi Okafor$/ }).click();
    await expect(who).toBeHidden();
  };
  const rows = page.getByRole('button', { name: /^Remove / });
  const both = page.getByRole('button', {
    name: /^Remove Goal · Ade Bello \(assist Chidi Okafor\) · 1'$/,
  });
  // What the server still counts. An event removed before it was ever sent was never there at all.
  const counting = async () =>
    (await send<EventRow[]>(api, 'get', `/api/matches/${matchId}/events`)).map((e) => e.type);

  await score();
  await expect(both).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(both).toContainText('Goal · Ade Bello (Chidi Okafor)');

  // The wrong assister: only that comes off.
  await both.click();
  await page.getByRole('button', { name: 'Remove only the assist' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveAccessibleName("Remove Goal · Ade Bello · 1'");

  // The wrong goal: its assist goes too, rather than being left behind.
  await score();
  await expect(rows).toHaveCount(2);
  await both.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.getByText(/queued/)).toHaveCount(0, { timeout: 30_000 });
  await expect(async () => expect(await counting()).toEqual(['goal'])).toPass({ timeout: 30_000 });
  await expect(rows).toHaveCount(1);

  await score();
  await expect(both).toBeVisible();
  await expect(page.getByText(/queued/)).toHaveCount(0, { timeout: 30_000 });
  for (const path of [`/matches/${matchId}`, `/m/${matchId}`]) {
    await page.goto(path);
    await expect(page.getByText('· Ade Bello (Chidi Okafor)')).toBeVisible({ timeout: 60_000 });
    const timeline = page.getByRole('heading', { name: 'Timeline' }).locator('xpath=..');
    await expect(timeline.getByText('Assist', { exact: true })).toHaveCount(0);
  }
});

test('Undo says what it took back, one tap at a time', async ({ page }) => {
  const { matchId } = await liveMatch('Undo Home', 'Undo Away', {
    homePlayers: ['Ade Bello', 'Chidi Okafor'],
  });
  await page.goto(`/matches/${matchId}/live`);
  await page.getByRole('button', { name: /Ade Bello$/ }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Goal', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Who assisted?' })
    .getByRole('button', { name: /Chidi Okafor$/ })
    .click();
  await expect(page.getByRole('status', { name: 'Score 1–0' })).toBeVisible();

  const undo = page.getByRole('button', { name: 'Undo' });
  const said = page.getByRole('status').filter({ hasText: /Removed|Nothing/ });
  await undo.click();
  await expect(said).toHaveText("Removed Assist · Chidi Okafor · 1'");
  await expect(page.getByRole('status', { name: 'Score 1–0' })).toBeVisible();
  await undo.click();
  await expect(said).toHaveText("Removed Goal · Ade Bello · 1'");
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible();
  await undo.click();
  await expect(said).toHaveText('Nothing to undo');
  // It clears itself, so it never sits over the timeline.
  await expect(said).toHaveCount(0, { timeout: 10_000 });
});

test('a team event leaves out what needs a player, and Escape closes the picker', async ({
  page,
}) => {
  const { matchId } = await liveMatch('Picker Home', 'Picker Away', { homePlayers: ['Ade Bello'] });
  await page.goto(`/matches/${matchId}/live`);

  const player = page.getByRole('button', { name: /Ade Bello$/ });
  await player.click({ timeout: 60_000 });
  const forPlayer = page.getByRole('dialog', { name: 'Ade Bello' });
  await expect(forPlayer.getByRole('button', { name: 'Assist' })).toBeVisible();
  await expect(forPlayer.getByRole('button', { name: 'Substitution' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(forPlayer).toBeHidden();
  await expect(player).toBeFocused();

  await page.getByRole('button', { name: 'Team event' }).first().click();
  const forTeam = page.getByRole('dialog', { name: 'Picker Home · team event' });
  await expect(forTeam.getByRole('button', { name: 'Goal', exact: true })).toBeVisible();
  await expect(forTeam.getByRole('button', { name: 'Yellow Card' })).toBeVisible();
  await expect(forTeam.getByRole('button', { name: 'Assist' })).toHaveCount(0);
  await expect(forTeam.getByRole('button', { name: 'Substitution' })).toHaveCount(0);
});

test('a saved match’s details can be reached from the home page', async ({ page }) => {
  const tag = Date.now().toString(36).slice(-5);
  const { api, team: home } = await registerTeam(`Reach Home ${tag}`, []);
  const { team: away } = await registerTeam(`Reach Away ${tag}`, []);
  await send(api, 'post', '/api/matches', {
    sport: 'FOOTBALL',
    homeTeamId: home.id,
    awayTeamId: away.id,
    scheduledAt: new Date('2027-01-09T10:30').toISOString(),
    venue: 'The Rec',
  });

  await page.goto('/');
  await page
    .getByRole('link')
    .filter({ hasText: `Reach Home ${tag}` })
    .click({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Kick off' })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Sat 9 Jan, 10:30')).toBeVisible();
  await page.getByRole('link', { name: 'Match details' }).click();
  await expect(page.getByRole('button', { name: 'Edit details' })).toBeVisible({ timeout: 60_000 });
});

test('undoing a goal while it is still being sent removes it for good', async ({ page }) => {
  const { api, matchId } = await liveMatch('Race Home', 'Race Away', {
    homePlayers: ['Ade Bello'],
  });
  // A slow signal: the server has the goal, but its answer takes a while to come back.
  let sent = false;
  await page.route('**/api/sync/events', async (route) => {
    const response = await route.fetch();
    sent = true;
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.fulfill({ response });
  });
  await page.goto(`/matches/${matchId}/live`);
  await page.getByRole('button', { name: /Ade Bello$/ }).click({ timeout: 60_000 });
  const answered = page.waitForResponse('**/api/sync/events');
  await page.getByRole('button', { name: 'Goal', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect.poll(() => sent, { timeout: 20_000 }).toBe(true);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible();

  await answered;
  await expect(async () =>
    expect(await send<EventRow[]>(api, 'get', `/api/matches/${matchId}/events`)).toEqual([]),
  ).toPass({ timeout: 20_000 });
  await expect(page.getByText(/queued/)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible();
});

test('undoing a goal whose upload never got an answer removes it on the server', async ({
  page,
}) => {
  const { api, matchId } = await liveMatch('Lost Home', 'Lost Away', {
    homePlayers: ['Ade Bello'],
  });
  // The server takes the goal, but the signal drops before its answer arrives.
  let lost = false;
  await page.route('**/api/sync/events', async (route) => {
    if (lost) return route.continue();
    await route.fetch();
    lost = true;
    await route.abort();
  });
  await page.goto(`/matches/${matchId}/live`);
  await page.getByRole('button', { name: /Ade Bello$/ }).click({ timeout: 60_000 });
  const failed = page.waitForEvent('requestfailed', (r) => r.url().endsWith('/api/sync/events'));
  await page.getByRole('button', { name: 'Goal', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await failed;
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible();
  await expect(async () =>
    expect(await send<EventRow[]>(api, 'get', `/api/matches/${matchId}/events`)).toEqual([]),
  ).toPass({ timeout: 25_000 });
  await expect(page.getByText(/queued/)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible();
});

test('undoing a goal the server refused clears it from the phone', async ({ page }) => {
  const { matchId } = await liveMatch('Refused Home', 'Refused Away', {
    homePlayers: ['Ade Bello'],
  });
  // As it answers someone who stopped being a scorer while the match was on.
  await page.route('**/api/sync/events', (route) =>
    route.fulfill({
      status: 403,
      headers: {
        'access-control-allow-origin': 'http://localhost:3000',
        'access-control-allow-credentials': 'true',
      },
      json: { statusCode: 403, message: 'Requires at least SCORER role' },
    }),
  );
  await page.goto(`/matches/${matchId}/live`);
  await page.getByRole('button', { name: /Ade Bello$/ }).click({ timeout: 60_000 });
  const refused = page.waitForResponse('**/api/sync/events');
  await page.getByRole('button', { name: 'Goal', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await refused;
  await expect(page.getByText('Syncing 1 queued change')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('status', { name: 'Score 0–0' })).toBeVisible();
  await expect(page.getByText(/queued/)).toHaveCount(0, { timeout: 20_000 });
});
