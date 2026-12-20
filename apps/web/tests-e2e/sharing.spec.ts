import { type APIRequestContext, expect, test } from '@playwright/test';
import { registerTeam, send } from './helpers/club-api';
import { goalAt, liveMatch } from './helpers/matches';

/**
 * What a scorer sends to the team's parents, and what the parents see when they open it. Runs in
 * the `editing` project as its fresh user, who sets each match up through the API.
 */

test.describe.configure({ timeout: 120_000 });

/** A meta tag's content in a page's HTML, as a link-preview fetcher reads it. */
async function metaTags(request: APIRequestContext, path: string) {
  const res = await request.get(path, { timeout: 60_000 });
  expect(res.ok(), `GET ${path} → ${res.status()}`).toBe(true);
  const html = await res.text();
  const decode = (v: string) =>
    v
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  return (property: string) => {
    const raw = html.match(
      new RegExp(`<meta (?:property|name)="${property}" content="([^"]*)"`),
    )?.[1];
    return raw === undefined ? undefined : decode(raw);
  };
}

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

test('a shared match link previews with the teams, the score and where it stands', async ({
  request,
}) => {
  const { api, matchId } = await liveMatch('Preview Home', 'Preview Away');
  await send(api, 'post', '/api/sync/events', { matchId, events: [goalAt(matchId, 'HOME', 3)] });

  const meta = await metaTags(request, `/m/${matchId}`);
  expect(meta('og:title')).toBe('Preview Home 1–0 Preview Away · Live');
  expect(meta('twitter:title')).toBe('Preview Home 1–0 Preview Away · Live');
  expect(meta('og:description')).toBeTruthy();

  // A picture of the scoreline, made for this match.
  const image = meta('og:image');
  expect(image).toContain(`/m/${matchId}/opengraph-image`);
  const res = await request.get(image!, { timeout: 60_000 });
  expect(res.ok()).toBe(true);
  expect(res.headers()['content-type']).toBe('image/png');
});

test('a shared club link previews with the club’s name', async ({ request }) => {
  const { api } = await liveMatch('Club Home', 'Club Away');
  await send(api, 'patch', `/api/orgs/${api.orgId}`, { isPublic: true });
  const me = await send<{ memberships: { orgId: string; orgName: string; slug: string }[] }>(
    api,
    'get',
    '/api/me',
  );
  const club = me.memberships.find((m) => m.orgId === api.orgId)!;

  const meta = await metaTags(request, `/o/${club.slug}`);
  expect(meta('og:title')).toBe(club.orgName);
  expect(meta('og:description')).toContain(club.orgName);
});

test('a parent with a shared match link can reach the competition’s table', async ({
  browser,
  request,
}) => {
  const { api, team: home, roster } = await registerTeam('Table Home U12', [{ name: 'Tolu Ade' }]);
  const { team: away } = await registerTeam('Table Away U12', []);
  const league = await send<{ id: string }>(api, 'post', '/api/competitions', {
    name: 'Under-12 League',
    sport: 'FOOTBALL',
    format: 'ROUND_ROBIN',
  });
  const match = await send<{ id: string }>(api, 'post', '/api/matches', {
    sport: 'FOOTBALL',
    homeTeamId: home.id,
    awayTeamId: away.id,
    statTier: 'BASIC',
    competitionId: league.id,
    startNow: true,
  });
  await send(api, 'post', '/api/sync/events', {
    matchId: match.id,
    events: [{ ...goalAt(match.id, 'HOME', 12), playerId: roster[0]!.playerId }],
  });
  await send(api, 'post', `/api/matches/${match.id}/clock`, { action: 'END' });
  await send(api, 'patch', `/api/orgs/${api.orgId}`, { isPublic: true });

  // A parent: no account, just the link from the team's group.
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  await page.goto(`/m/${match.id}`);
  await page.getByRole('link', { name: 'Under-12 League table' }).click({ timeout: 60_000 });
  await page.waitForURL(`**/c/${league.id}`, { timeout: 60_000 });

  await expect(page.getByRole('heading', { name: 'Under-12 League' })).toBeVisible();
  // A public page: no members' nav covering the results.
  await expect(page.getByRole('navigation')).toHaveCount(0);
  const leader = page.getByRole('row').filter({ hasText: 'Table Home U12' });
  await expect(leader.getByRole('cell').last()).toHaveText('3');
  await expect(page.getByRole('region', { name: 'Top scorers' })).toContainText('Tolu Ade');
  await expect(page.getByRole('link', { name: /Table Home U12.*Table Away U12/ })).toHaveAttribute(
    'href',
    `/m/${match.id}`,
  );

  // Shared on its own, the table's link previews with the competition's name.
  const meta = await metaTags(request, `/c/${league.id}`);
  expect(meta('og:title')).toBe('Under-12 League');
  expect(meta('og:description')).toContain('top scorers');

  // The club's own page lists it too.
  const me = await send<{ memberships: { orgId: string; slug: string }[] }>(api, 'get', '/api/me');
  await page.goto(`/o/${me.memberships.find((m) => m.orgId === api.orgId)!.slug}`);
  // By href: a CI retry runs this again in the same club, so the name alone may not be unique.
  await expect(page.locator(`a[href="/c/${league.id}"]`)).toContainText('Under-12 League');
  await context.close();
});
