import { type Page, expect, test } from '@playwright/test';
import { type RosterRow, clubApi, registerTeam, send } from './helpers/club-api';
import { goalAt, liveMatch } from './helpers/matches';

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

// A request still on its way through a test's own route would otherwise fail the whole run.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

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

// A 1×1 PNG: enough for the cropper to open on.
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('cropping a new logo happens on top of the team sheet', async ({ page }) => {
  const { team } = await registerTeam('Crop Me FC', []);

  await page.goto(`/teams/${team.id}`);
  await page.getByRole('button', { name: 'Edit team' }).click();
  const sheet = page.getByRole('dialog', { name: 'Edit team' });
  const save = sheet.getByRole('button', { name: 'Save' });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();

  /** The text of the button a tap at the middle of Save would actually land on. */
  const buttonOverSave = async () => {
    const box = (await save.boundingBox())!;
    return page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.textContent?.trim() ?? null,
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
  };
  expect(await buttonOverSave()).toBe('Save');

  await sheet
    .locator('input[type="file"]')
    .setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: PIXEL });
  const cropper = page.getByRole('dialog', { name: 'Crop photo' });
  await expect(cropper).toBeVisible();
  // The cropper covers the sheet: its Save can't be tapped mid-crop.
  expect(await buttonOverSave()).not.toBe('Save');

  // Escape backs out of the crop only, back to the sheet.
  await page.keyboard.press('Escape');
  await expect(cropper).toBeHidden();
  await expect(sheet).toBeVisible();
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

test('a club of one reaches its settings from the header, and the public-page switch is labelled', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Club settings' }).click({ timeout: 60_000 });
  await expect(page).toHaveURL(/\/org$/, { timeout: 60_000 });

  const toggle = page.getByRole('switch', { name: 'Public page' });
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  // The knob sits inside its track, whichever way the switch is set.
  const track = (await toggle.boundingBox())!;
  const knob = (await toggle.locator('span').boundingBox())!;
  expect(knob.x).toBeGreaterThanOrEqual(track.x);
  expect(knob.x + knob.width).toBeLessThanOrEqual(track.x + track.width);
});

test('a team page says when its season could not load, and Retry fetches it', async ({ page }) => {
  const { team } = await registerTeam('Season Retry', []);
  const stats = new RegExp(`/api/teams/${team.id}/stats`);
  await page.route(stats, (r) => r.abort());
  await page.goto(`/teams/${team.id}`);
  await expect(page.getByText('Couldn’t load this season')).toBeVisible({ timeout: 60_000 });
  await page.unroute(stats);
  await page.getByRole('button', { name: 'Retry this season' }).click();
  await expect(page.getByText('Couldn’t load this season')).toBeHidden();
});

test('a new club sees competitions on the home page before it has any', async ({ page }) => {
  // A club with no matches and no competitions yet, whatever this user has made so far.
  for (const path of [/\/api\/competitions(\?.*)?$/, /\/api\/matches(\?.*)?$/]) {
    await page.route(path, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: [] });
    });
  }
  await page.goto('/');
  await expect(page.getByText('No matches yet')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('link', { name: 'Start a competition' }).click();
  await expect(page).toHaveURL(/\/competitions\/new$/, { timeout: 60_000 });
});

interface MatchRow {
  id: string;
  homeTeam: { name: string };
  scheduledAt: string;
  venue: string | null;
  periodLengthMs: number;
}

test('a match saved for later keeps its day, kick-off and venue, and a scorer can change them', async ({
  page,
}) => {
  // Unique per run: a CI retry plays this again in the same club.
  const tag = Date.now().toString(36).slice(-5);
  const homeName = `Later Home ${tag}`;
  const awayName = `Later Away ${tag}`;
  const { api } = await registerTeam(homeName, []);
  await registerTeam(awayName, []);

  await page.goto('/matches/new');
  const side = (label: string) =>
    page.getByText(label, { exact: true }).locator('xpath=following-sibling::*[1]');
  await side('Home').getByRole('button', { name: homeName }).click({ timeout: 60_000 });
  await side('Away').getByRole('button', { name: awayName }).click();
  await page.getByRole('button', { name: 'Next: Lineups' }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();

  await page.getByLabel('Venue').fill('Hackney Marshes, pitch 3');
  const later = page.getByRole('button', { name: 'Save for later' });
  // Saving for later needs to know when: no more fixtures dated the moment they were made.
  await expect(later).toBeDisabled();
  // On a dark page the browser must draw its own calendar and clock icons light.
  await expect(page.getByLabel('Date')).toHaveCSS('color-scheme', 'dark');
  await page.getByLabel('Date').fill('2027-01-09');
  await page.getByLabel('Kick-off time').fill('10:30');
  await later.click();

  await expect(page).toHaveURL(/localhost:3000\/$/, { timeout: 60_000 });
  const card = page.getByRole('link').filter({ hasText: homeName });
  await expect(card).toContainText('Sat 9 Jan, 10:30', { timeout: 30_000 });
  await expect(card).toContainText('Hackney Marshes, pitch 3');

  const saved = (await send<MatchRow[]>(api, 'get', '/api/matches')).find(
    (m) => m.homeTeam.name === homeName,
  )!;
  expect(saved.scheduledAt).toBe(new Date('2027-01-09T10:30').toISOString());

  // The kick-off moves, the ground changes, and the halves turn out shorter than planned.
  await page.goto(`/matches/${saved.id}`);
  await page.getByRole('button', { name: 'Edit details' }).click({ timeout: 60_000 });
  const sheet = page.getByRole('dialog', { name: 'Match details' });
  await sheet.getByLabel('Kick-off time').fill('11:15');
  await sheet.getByLabel('Venue').fill('The Rec');
  await sheet.getByRole('radio', { name: '25 min' }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText('Sat 9 Jan, 11:15')).toBeVisible();
  await expect(page.getByText('The Rec')).toBeVisible();

  const changed = await send<MatchRow>(api, 'get', `/api/matches/${saved.id}`);
  expect(changed.scheduledAt).toBe(new Date('2027-01-09T11:15').toISOString());
  expect(changed.venue).toBe('The Rec');
  expect(changed.periodLengthMs).toBe(25 * 60_000);

  // Parents see it coming up on the club's public page, at its new time.
  await send(api, 'patch', `/api/orgs/${api.orgId}`, { isPublic: true });
  const me = await send<{ memberships: { orgId: string; slug: string }[] }>(api, 'get', '/api/me');
  await page.goto(`/o/${me.memberships.find((m) => m.orgId === api.orgId)!.slug}`);
  const fixture = page.locator(`a[href="/m/${saved.id}"]`);
  await expect(fixture.locator('time')).toHaveText('Sat 9 Jan11:15', { timeout: 60_000 });
});

test('a double tap on Next does not start the match', async ({ page }) => {
  const tag = Date.now().toString(36).slice(-5);
  const homeName = `Twice Home ${tag}`;
  const awayName = `Twice Away ${tag}`;
  await registerTeam(homeName, []);
  await registerTeam(awayName, []);

  let created = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === '/api/matches') created += 1;
  });

  await page.goto('/matches/new');
  const side = (label: string) =>
    page.getByText(label, { exact: true }).locator('xpath=following-sibling::*[1]');
  await side('Home').getByRole('button', { name: homeName }).click({ timeout: 60_000 });
  await side('Away').getByRole('button', { name: awayName }).click();
  await page.getByRole('button', { name: 'Next: Lineups' }).click();

  const next = page.getByRole('button', { name: 'Next', exact: true });
  const startNow = page.getByRole('button', { name: 'Start match now' });
  const centre = async (button: typeof next) => {
    const box = (await button.boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };

  // How the two line up depends on the squads and the screen, so learn where Start sits, go
  // back, and put the second tap exactly there: the worst case.
  await next.click();
  await startNow.click({ trial: true });
  const startAt = await centre(startNow);
  await page.getByRole('button', { name: 'Back' }).click();
  await next.click({ trial: true });
  const nextAt = await centre(next);

  await page.mouse.click(...nextAt);
  await page.mouse.click(...startAt);

  // Long enough for a match to have been asked for, had the second tap counted.
  await expect(startNow).toBeVisible();
  await page.waitForTimeout(1_500);
  expect(created).toBe(0);
  await expect(page).toHaveURL(/\/matches\/new$/);

  // Meant, it still starts.
  await startNow.click();
  await expect(page).toHaveURL(/\/matches\/[^/]+\/live$/, { timeout: 60_000 });
  expect(created).toBe(1);
});

test('once the first half is over, a match’s half length is shown but no longer offered', async ({
  page,
}) => {
  const { api, matchId } = await liveMatch('Locked Home', 'Locked Away', {
    periodLengthMs: 30 * 60_000,
  });
  await send(api, 'post', `/api/matches/${matchId}/clock`, { action: 'END_PERIOD' });

  await page.goto(`/matches/${matchId}`);
  await page.getByRole('button', { name: 'Edit details' }).click({ timeout: 60_000 });
  const sheet = page.getByRole('dialog', { name: 'Match details' });
  await expect(sheet.getByText('30 minutes a half')).toBeVisible();
  await expect(sheet.getByRole('radiogroup')).toHaveCount(0);
});

test('an owner deletes a match from its details, once told what goes with it', async ({ page }) => {
  const { api, matchId } = await liveMatch('Delete Home', 'Delete Away');
  const goals = [goalAt(matchId, 'HOME', 3), goalAt(matchId, 'AWAY', 9)];
  await send(api, 'post', '/api/sync/events', { matchId, events: goals });

  await page.goto(`/matches/${matchId}`);
  await expect(page.getByRole('status', { name: 'Score 1–1' })).toBeVisible({ timeout: 60_000 });
  const ask = page.getByRole('dialog', { name: 'Delete this match?' });
  const openAsk = async () => {
    await page.getByRole('button', { name: 'Edit details' }).click();
    await page
      .getByRole('dialog', { name: 'Match details' })
      .getByRole('button', { name: 'Delete match' })
      .click();
  };

  await openAsk();
  await expect(ask).toContainText('2 goals go with it');
  await expect(ask).toContainText('This can’t be undone.');
  await ask.getByRole('button', { name: 'Keep it' }).click();
  await expect(ask).toBeHidden();
  await send(api, 'get', `/api/matches/${matchId}`);

  await openAsk();
  await ask.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page).toHaveURL(/localhost:3000\/$/, { timeout: 60_000 });

  // The link a parent was sent says so, rather than showing a match that's gone.
  await page.goto(`/m/${matchId}`);
  await expect(page.getByText('This match could not be found.')).toBeVisible({ timeout: 60_000 });
});

/** The new-match form, filled in for two fresh teams and waiting on its last step. */
async function readyToStart(page: Page, name: string) {
  const tag = Date.now().toString(36).slice(-5);
  const homeName = `${name} Home ${tag}`;
  const awayName = `${name} Away ${tag}`;
  const { api } = await registerTeam(homeName, []);
  await registerTeam(awayName, []);
  await page.goto('/matches/new');
  const side = (label: string) =>
    page.getByText(label, { exact: true }).locator('xpath=following-sibling::*[1]');
  await side('Home').getByRole('button', { name: homeName }).click({ timeout: 60_000 });
  await side('Away').getByRole('button', { name: awayName }).click();
  await page.getByRole('button', { name: 'Next: Lineups' }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  const made = async () =>
    (await send<MatchRow[]>(api, 'get', '/api/matches')).filter(
      (m) => m.homeTeam.name === homeName,
    );
  return { startNow: page.getByRole('button', { name: 'Start match now' }), made };
}

const noSignal = 'Couldn’t reach Bleachers. Check your signal and try again.';

test('pressing Start again after the answer was lost opens the same match', async ({ page }) => {
  const { startNow, made } = await readyToStart(page, 'Lost');
  let lost = false;
  await page.route(/\/api\/matches$/, async (route) => {
    if (lost || route.request().method() !== 'POST') return route.fallback();
    lost = true;
    await route.fetch(); // The server makes the match…
    await route.abort(); // …and the signal drops before the phone hears about it.
  });

  await startNow.click();
  await expect(page.getByText(noSignal)).toBeVisible({ timeout: 30_000 });
  const [first] = await made();

  await startNow.click();
  await expect(page).toHaveURL(new RegExp(`/matches/${first!.id}/live$`), { timeout: 60_000 });
  expect(await made()).toHaveLength(1);
});

test('Start opens the match without waiting for anything else to load', async ({ page }) => {
  const { startNow } = await readyToStart(page, 'Prompt');
  // From here on the phone gets one answer, about the match it made. The rest never arrive.
  await page.route(/\/api\/matches(\/[^/]+)?$/, (route) =>
    route.request().method() === 'POST' ? route.fallback() : undefined,
  );

  await startNow.click();
  await expect(page).toHaveURL(/\/matches\/[^/]+\/live$/, { timeout: 60_000 });
  await expect(page.getByText(/^Prompt Home/).first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Team event' }).first()).toBeVisible();
});

test('a match saved for later is on the home page at once', async ({ page }) => {
  const { made } = await readyToStart(page, 'Saved');
  await page.getByLabel('Date').fill('2027-01-09');
  await page.getByLabel('Kick-off time').fill('10:30');
  // The list, asked for again, never arrives.
  await page.route(/\/api\/matches$/, (route) =>
    route.request().method() === 'POST' ? route.fallback() : undefined,
  );

  await page.getByRole('button', { name: 'Save for later' }).click();
  await expect(page).toHaveURL(/localhost:3000\/$/, { timeout: 60_000 });
  const card = page.getByRole('link').filter({ hasText: /Saved Home/ });
  await expect(card).toHaveCount(1, { timeout: 10_000 });
  await expect(card).toContainText('Sat 9 Jan, 10:30');
  expect(await made()).toHaveLength(1);
});

test('a match that couldn’t be made says why, where it can be seen, and can be tried again', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const { startNow, made } = await readyToStart(page, 'Refused');
  await page.getByLabel('Date').fill('2027-01-09');
  await page.getByLabel('Kick-off time').fill('10:30');
  const create = /\/api\/matches$/;
  await page.route(create, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 500,
          headers: { 'access-control-allow-origin': '*' },
          json: { statusCode: 500, message: 'Internal server error' },
        })
      : route.fallback(),
  );
  for (const button of [startNow, page.getByRole('button', { name: 'Save for later' })]) {
    await button.click();
    await expect(
      page.getByText('Something went wrong on our side. Try again in a moment.'),
    ).toBeInViewport({ timeout: 30_000 });
    await expect(page.getByText('Internal server error')).toHaveCount(0);
    await expect(button).toBeEnabled();
  }
  await page.unroute(create);

  // With no signal it says so at once. Left waiting, it would start by itself on reconnecting,
  // however long that took.
  await context.setOffline(true);
  await startNow.click();
  await expect(page.getByText(noSignal)).toBeInViewport({ timeout: 10_000 });
  await context.setOffline(false);
  await page.waitForTimeout(1_500);
  expect(await made()).toHaveLength(0);

  await startNow.click();
  await expect(page).toHaveURL(/\/matches\/[^/]+\/live$/, { timeout: 60_000 });
  expect(await made()).toHaveLength(1);
});

test.describe('without the service worker, which would fetch the next page out of reach', () => {
  test.use({ serviceWorkers: 'block' });

  test('Start and Save stay locked while the new match opens', async ({ page }) => {
    const { startNow } = await readyToStart(page, 'Locked');
    await page.getByLabel('Date').fill('2027-01-09');
    await page.getByLabel('Kick-off time').fill('10:30');
    // A slow phone: the match is made and its page asked for, but that takes a while to arrive.
    let open = () => {};
    const arrived = new Promise<void>((resolve) => (open = resolve));
    let ask = () => {};
    const asked = new Promise<void>((resolve) => (ask = resolve));
    await page.route(/\/matches\/[^/]+\/live/, async (route) => {
      ask();
      await arrived;
      await route.fallback();
    });

    await startNow.click();
    await asked;
    // Long enough for the buttons to have come back, had nothing kept them locked.
    await page.waitForTimeout(500);
    await expect(startNow).toBeDisabled({ timeout: 1 });
    await expect(page.getByRole('button', { name: 'Save for later' })).toBeDisabled({ timeout: 1 });

    open();
    await expect(page).toHaveURL(/\/matches\/[^/]+\/live$/, { timeout: 60_000 });
  });
});
