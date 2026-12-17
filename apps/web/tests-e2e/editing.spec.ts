import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type APIRequestContext, expect, request, test } from '@playwright/test';

/**
 * Editing what a club has already set up: a team's name and colour, a squad's shirt numbers and
 * membership, a player's name, a competition's name. Runs as its own fresh user (the `editing`
 * project, see `setup/auth.setup.ts`), which owns its personal club, so it can edit everything.
 *
 * Each test makes its own data straight through the API, then does the edit in the UI.
 */

// Like the wizard's: the dev server compiles a route on its first visit, which alone has taken
// 45s on a cold server, before the test has done anything.
test.describe.configure({ timeout: 120_000 });

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.resolve(__dirname, '.auth/editor.json');
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

interface RosterRow {
  playerId: string;
  jerseyNumber: string | null;
  player: { id: string; name: string };
}

/** The signed-in user's access token, from the storageState the setup project wrote. */
function accessToken(): string {
  const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as {
    origins: { localStorage: { name: string; value: string }[] }[];
  };
  const entry = state.origins[0]!.localStorage.find((e) => e.name.endsWith('-auth-token'))!;
  return (JSON.parse(entry.value) as { access_token: string }).access_token;
}

async function clubApi() {
  const ctx = await request.newContext({
    baseURL: API,
    extraHTTPHeaders: { Authorization: `Bearer ${accessToken()}` },
  });
  // The first request for a brand-new user can land while the database is waking up: retry it.
  let orgId = '';
  await expect(async () => {
    const res = await ctx.get('/api/me');
    expect(res.ok()).toBe(true);
    const me = (await res.json()) as { memberships: { orgId: string }[] };
    orgId = me.memberships[0]!.orgId;
  }).toPass({ timeout: 30_000 });
  return { ctx, orgId };
}

async function send<T>(
  api: { ctx: APIRequestContext; orgId: string },
  method: 'get' | 'post',
  url: string,
  data?: unknown,
): Promise<T> {
  const res = await api.ctx[method](url, { data, headers: { 'X-Organization-Id': api.orgId } });
  expect(res.ok(), `${method.toUpperCase()} ${url} → ${res.status()}`).toBe(true);
  return (await res.json()) as T;
}

async function registerTeam(name: string, players: { name: string; jerseyNumber?: string }[]) {
  const api = await clubApi();
  const { team, roster } = await send<{ team: { id: string }; roster: RosterRow[] }>(
    api,
    'post',
    '/api/teams/register',
    { name, colors: { primary: '#1E90FF' }, players },
  );
  return { api, team, roster };
}

test('a scorer renames and recolours a team', async ({ page }) => {
  const { api, team } = await registerTeam('Edit Me FC', [{ name: 'Ade Bello' }]);

  await page.goto(`/teams/${team.id}`);
  await page.getByRole('button', { name: 'Edit team' }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit team' });
  await sheet.getByLabel('Team name').fill('Edited FC');
  await sheet.getByRole('button', { name: 'Colour #E23B3B' }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();

  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Edited FC' })).toBeVisible();
  const teams = await send<{ id: string; name: string; colors: { primary: string } }[]>(
    api,
    'get',
    '/api/teams',
  );
  const saved = teams.find((t) => t.id === team.id);
  expect(saved?.name).toBe('Edited FC');
  expect(saved?.colors.primary).toBe('#E23B3B');
});

test('a scorer changes a shirt number and takes a player off the team', async ({ page }) => {
  const { api, team } = await registerTeam('Squad FC', [
    { name: 'Ade Bello', jerseyNumber: '4' },
    { name: 'Ben Cole' },
  ]);

  await page.goto(`/teams/${team.id}`);
  await page.getByRole('button', { name: 'Edit Ade Bello' }).click();
  const ade = page.getByRole('dialog', { name: 'Ade Bello' });
  await expect(ade.getByLabel('Shirt number')).toHaveValue('4');
  await ade.getByLabel('Shirt number').fill('9');
  await ade.getByRole('button', { name: 'Save' }).click();
  await expect(ade).toBeHidden();
  await expect(page.getByRole('link', { name: /Ade Bello/ })).toContainText('#9');

  await page.getByRole('button', { name: 'Edit Ben Cole' }).click();
  const ben = page.getByRole('dialog', { name: 'Ben Cole' });
  await ben.getByRole('button', { name: 'Take off this team' }).click();
  await ben.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('link', { name: /Ben Cole/ })).toHaveCount(0);

  const roster = await send<RosterRow[]>(api, 'get', `/api/teams/${team.id}/roster`);
  expect(roster.map((r) => [r.player.name, r.jerseyNumber])).toEqual([['Ade Bello', '9']]);
  // Off the team, still in the club: their past matches and stats stay theirs.
  const players = await send<{ name: string }[]>(api, 'get', '/api/players');
  expect(players.map((p) => p.name)).toContain('Ben Cole');
});

test('a scorer renames a player', async ({ page }) => {
  const { roster } = await registerTeam('Rename FC', [{ name: 'Ade Bello' }]);

  await page.goto(`/players/${roster[0]!.playerId}`);
  await page.getByRole('button', { name: 'Edit player' }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit player' });
  await expect(sheet.getByLabel('Name')).toHaveValue('Ade Bello');
  await sheet.getByLabel('Name').fill('Adebayo Bello');
  await sheet.getByRole('button', { name: 'Save' }).click();

  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Adebayo Bello' })).toBeVisible();
});

test('a scorer renames a competition', async ({ page }) => {
  const api = await clubApi();
  const competition = await send<{ id: string }>(api, 'post', '/api/competitions', {
    name: 'Sunday League',
    sport: 'FOOTBALL',
    format: 'ROUND_ROBIN',
  });

  await page.goto(`/competitions/${competition.id}`);
  await page.getByRole('button', { name: 'Edit competition' }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit competition' });
  await sheet.getByLabel('Competition name').fill('Sunday Premier');
  await sheet.getByRole('button', { name: 'Save' }).click();

  await expect(sheet).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Sunday Premier' })).toBeVisible();
});
