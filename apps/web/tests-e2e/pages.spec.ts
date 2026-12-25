import { type Locator, expect, test } from '@playwright/test';
import { registerTeam, send } from './helpers/club-api';
import { cutShort, goalAt, liveMatch } from './helpers/matches';

/**
 * The pages people read between matches: the home page's cards, a league's table, a team, the
 * players, and what a parent finds on the club's public page. Runs in the `editing` project as its
 * fresh user, who sets each club up through the API.
 */

test.describe.configure({ timeout: 120_000 });

/** Unique per run: a CI retry plays the test again in the same club. */
const tag = () => Date.now().toString(36).slice(-5);

type Api = Awaited<ReturnType<typeof registerTeam>>['api'];

/** A match already played, final score and all. */
async function played(
  api: Api,
  home: { id: string },
  away: { id: string },
  [homeGoals, awayGoals]: [number, number],
  opts: { competitionId?: string; scheduledAt?: string } = {},
) {
  const match = await send<{ id: string }>(api, 'post', '/api/matches', {
    sport: 'FOOTBALL',
    homeTeamId: home.id,
    awayTeamId: away.id,
    startNow: true,
    ...opts,
  });
  const goals = [
    ...Array.from({ length: homeGoals }, (_, i) => goalAt(match.id, 'HOME', i + 1)),
    ...Array.from({ length: awayGoals }, (_, i) => goalAt(match.id, 'AWAY', i + 20)),
  ];
  if (goals.length > 0) {
    await send(api, 'post', '/api/sync/events', { matchId: match.id, events: goals });
  }
  await send(api, 'post', `/api/matches/${match.id}/clock`, { action: 'END' });
  return match;
}

/** Each team's name on a match card or row, then its score. */
const scoreline = (home: string, homeScore: number, away: string, awayScore: number) =>
  new RegExp(`${home}\\s*${homeScore}\\s*${away}\\s*${awayScore}`);

test('a finished match shows its score and the day it was played, from the start', async ({
  page,
}) => {
  const t = tag();
  const { api, team: home } = await registerTeam(`Dated Home ${t}`, []);
  const { team: away } = await registerTeam(`Dated Away ${t}`, []);
  await played(api, home, away, [2, 1], { scheduledAt: '2025-12-13T10:30:00.000Z' });

  // Nothing but the list itself to get a score from: the card can't be waiting for more.
  await page.route(/\/api\/matches\/[^/]+\/stats$/, (route) => route.abort());
  await page.goto(`/teams/${home.id}`);
  const card = page.getByRole('link', { name: new RegExp(`Dated Away ${t}`) });
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card).toContainText(scoreline(`Dated Home ${t}`, 2, `Dated Away ${t}`, 1));
  await expect(card).toContainText('FT');
  await expect(card).toContainText('Sat 13 Dec 2025');
  await expect(card).not.toContainText(/completed|basic/i);
});

test('half time stays under Live now, and a match not yet played has no score', async ({
  page,
}) => {
  const t = tag();
  const { api, matchId } = await liveMatch(`Break Home ${t}`, `Break Away ${t}`);
  await send(api, 'post', `/api/matches/${matchId}/clock`, { action: 'END_PERIOD' });
  const { team: home } = await registerTeam(`Later Home ${t}`, []);
  const { team: away } = await registerTeam(`Later Away ${t}`, []);
  await send(api, 'post', '/api/matches', {
    sport: 'FOOTBALL',
    homeTeamId: home.id,
    awayTeamId: away.id,
    scheduledAt: new Date(Date.now() + 3 * 24 * 60 * 60_000).toISOString(),
  });

  await page.goto('/');
  const live = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Live now' }) });
  const atBreak = live.getByRole('link', { name: new RegExp(`Break Home ${t}`) });
  await expect(atBreak).toBeVisible({ timeout: 60_000 });
  await expect(atBreak).toContainText('HT');
  await expect(atBreak).toHaveAttribute('href', `/matches/${matchId}/live`);

  const later = page.getByRole('link', { name: new RegExp(`Later Home ${t}`) });
  await expect(later).toContainText(/\d\d:\d\d/);
  await expect(later).toContainText(new RegExp(`Later Home ${t}\\s*Later Away ${t}$`));
});

test('going back from live scoring shows the new score at once', async ({ page }) => {
  const t = tag();
  const { matchId } = await liveMatch(`Back Home ${t}`, `Back Away ${t}`);
  await page.goto('/');
  const card = page.getByRole('link', { name: new RegExp(`Back Home ${t}`) });
  await expect(card).toContainText(scoreline(`Back Home ${t}`, 0, `Back Away ${t}`, 0), {
    timeout: 60_000,
  });

  await card.click();
  await page.waitForURL(`**/matches/${matchId}/live`, { timeout: 60_000 });
  await page.getByRole('button', { name: 'Team event' }).first().click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Goal', exact: true }).click();
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Score 1–0' })).toBeVisible();

  // A slow signal: the list can't be fetched again, so this is what the phone already knows.
  await page.route(/\/api\/matches$/, () => {});
  await page.goBack();
  await expect(card).toContainText(scoreline(`Back Home ${t}`, 1, `Back Away ${t}`, 0));
});

test('the league table counts wins, draws and losses, and fits a small phone', async ({ page }) => {
  const t = tag();
  const long = `Manchester Road Juniors ${t}`;
  const { api, team: a } = await registerTeam(long, []);
  const { team: b } = await registerTeam(`Raya ${t}`, []);
  const league = await send<{ id: string }>(api, 'post', '/api/competitions', {
    name: `Table League ${t}`,
    sport: 'FOOTBALL',
    format: 'ROUND_ROBIN',
  });
  for (const score of [
    [2, 0],
    [1, 1],
    [0, 1],
  ] as [number, number][]) {
    await played(api, a, b, score, { competitionId: league.id });
  }

  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto(`/competitions/${league.id}`);
  const table = page.getByRole('table');
  await expect(table).toBeVisible({ timeout: 60_000 });
  for (const column of ['Played', 'Won', 'Drawn', 'Lost', 'Goal difference', 'Points']) {
    await expect(table.getByRole('columnheader', { name: column }), column).toBeVisible();
  }
  const row = table.getByRole('row').filter({ hasText: long });
  await expect(row.getByRole('cell')).toHaveText(['1', long, '3', '1', '1', '1', '+1', '4']);
  expect(await cutShort(row.getByRole('cell').nth(1))).toBe(false);
  // Nothing pushed off the side of the screen.
  const box = (await table.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(360);
});

test('a parent can open a team from the club’s page, and nobody’s name is on it', async ({
  browser,
  request,
}) => {
  const t = tag();
  const name = `Manchester Road Juniors ${t}`;
  const { api, team, roster } = await registerTeam(name, [{ name: `Kid ${t}` }]);
  const { team: other } = await registerTeam(`Union Athletic Colts ${t}`, []);
  const match = await played(api, team, other, [3, 0]);
  await send(api, 'patch', `/api/orgs/${api.orgId}`, { isPublic: true });
  const me = await send<{ memberships: { orgId: string; slug: string }[] }>(api, 'get', '/api/me');
  const club = `/o/${me.memberships.find((m) => m.orgId === api.orgId)!.slug}`;

  // A parent: no account, on a phone.
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 375, height: 720 },
  });
  const page = await context.newPage();
  await page.goto(club);
  const result = page.locator(`a[href="/m/${match.id}"]`);
  await expect(result).toBeVisible({ timeout: 60_000 });
  // The names in full, and when it was.
  const whole = async (row: Locator) => {
    await expect(row).toContainText(scoreline(name, 3, `Union Athletic Colts ${t}`, 0));
    for (const n of [name, `Union Athletic Colts ${t}`]) {
      expect(await cutShort(row.getByText(n, { exact: true })), n).toBe(false);
    }
    await expect(row).toContainText('Today');
  };
  await whole(result);
  await expect(page.getByRole('link', { name: 'Open Bleachers' })).toHaveCount(1);

  await page.getByRole('link', { name, exact: true }).click();
  await page.waitForURL(`**/t/${team.id}`, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Record' })).toContainText(/1\s*Won/);
  await whole(page.locator(`a[href="/m/${match.id}"]`));
  await expect(page.locator(`a[href="${club}"]`)).toBeVisible();
  // These are children: the squad stays with the club.
  expect(roster).toHaveLength(1);
  await expect(page.locator('body')).not.toContainText(`Kid ${t}`);

  // Shared on its own, the link previews with the team's name.
  const html = await (await request.get(`/t/${team.id}`, { timeout: 60_000 })).text();
  expect(html).toContain(`<meta property="og:title" content="${name}"`);
  await context.close();
});

test('a player can be found by name or by team', async ({ page }) => {
  const t = tag();
  await registerTeam(`Reds ${t}`, [{ name: `Zoë Quill ${t}`, jerseyNumber: '7' }]);
  await registerTeam(`Blues ${t}`, [{ name: `Kofi Mensah ${t}` }]);

  await page.goto('/players');
  const zoe = page.getByRole('link', { name: new RegExp(`Zoë Quill ${t}`) });
  const kofi = page.getByRole('link', { name: new RegExp(`Kofi Mensah ${t}`) });
  await expect(zoe).toContainText(`Reds ${t} #7`, { timeout: 60_000 });
  await expect(kofi).toContainText(`Blues ${t}`);

  const search = page.getByRole('searchbox', { name: 'Search players' });
  await search.fill(`zoe ${t}`);
  await expect(kofi).toHaveCount(0);
  await expect(zoe).toBeVisible();
  await search.fill(`blues ${t}`);
  await expect(zoe).toHaveCount(0);
  await expect(kofi).toBeVisible();

  await search.fill('nobody at all');
  await expect(page.getByText('No players found')).toBeVisible();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(zoe).toBeVisible();
  await expect(search).toHaveValue('');
});

test('a team’s page opens on its squad, with adding players a tap away below', async ({ page }) => {
  const t = tag();
  const squad = ['Ade', 'Bola', 'Chidi', 'Dayo', 'Emeka', 'Femi', 'Gbenga', 'Hassan'];
  const { team } = await registerTeam(
    `Order FC ${t}`,
    squad.map((name, i) => ({ name: `${name} ${t}`, jerseyNumber: String(i + 1) })),
  );

  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto(`/teams/${team.id}`);
  const first = page.getByRole('link', { name: new RegExp(`Ade ${t}`) });
  await expect(first).toBeInViewport({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Squad 8' })).toBeVisible();
  const field = page.getByLabel('Player name');
  await expect(field).not.toBeInViewport();

  await page.getByRole('link', { name: 'Add players' }).click();
  await expect(field).toBeInViewport();
  await field.fill(`Ife ${t}`);
  await page.getByRole('button', { name: 'Add player', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Squad 9' })).toBeVisible({ timeout: 30_000 });
  // Ready for the next one, without having to scroll back to it.
  await expect(field).toHaveValue('');
  await expect(field).toBeInViewport();
});
