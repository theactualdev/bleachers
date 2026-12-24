import { expect, test } from '@playwright/test';
import { VIEWER_STATE, clubApi, registerTeam, send } from './helpers/club-api';
import { goalAt, liveMatch } from './helpers/matches';

/**
 * The live page in the cases the wizard's end-to-end run doesn't reach: removing an event with no
 * signal on the touchline, or from early in a long match, and a club viewer following along.
 * Runs in the `editing` project as its fresh user; each test sets up its own match through the API.
 */

test.describe.configure({ timeout: 120_000 });

interface EventRow {
  id: string;
  voided: boolean;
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

  await page.goto(`/matches/${matchId}`);
  await page.getByRole('link', { name: 'Follow live' }).click({ timeout: 30_000 });
  await page.waitForURL(`**/matches/${matchId}/live`, { timeout: 60_000 });
  await expect(page.getByRole('status', { name: 'Score 1–0' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Only the club’s scorers can record events')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Remove Goal/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Team event' }).first()).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Pause match' })).toBeDisabled();
  await context.close();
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
