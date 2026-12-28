import { expect, test } from '@playwright/test';
import { type RosterRow, clubApi, registerTeam, send } from './helpers/club-api';

/**
 * Setting a club up: getting a squad in from the list a coach already has, picking who's playing,
 * and starting a competition. Runs as the `editing` project's fresh user.
 */

// The dev server compiles a route on its first visit, which alone has taken 45s on a cold one.
test.describe.configure({ timeout: 120_000 });

// A request still on its way through a test's own route would otherwise fail the whole run.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

/** Unique per run: a CI retry plays the test again in the same club. */
const tag = () => Date.now().toString(36).slice(-5);

const squadOf = (roster: RosterRow[]) =>
  roster.map((r) => `${r.player.name} ${r.jerseyNumber ?? '-'}`).sort();

test('a coach pastes the squad in while making the team', async ({ page }) => {
  await page.goto('/teams/new');
  await page.getByPlaceholder('Team name…').fill(`Pasted FC ${tag()}`);
  await page.getByRole('button', { name: 'Next: squad' }).click();

  await page.getByRole('button', { name: 'Paste a list' }).click();
  const sheet = page.getByRole('dialog', { name: 'Paste a squad list' });
  await sheet
    .getByLabel('Squad list')
    .fill('Under-12s\n7 Ade Bello 07700 900123\nChidi Okafor (GK)\nTunde Bakare 10');
  // What will be added, and what won't, before anything is.
  await expect(sheet.getByRole('listitem')).toHaveText([
    /7\s*Ade Bello$/,
    /Chidi Okafor$/,
    /10\s*Tunde Bakare$/,
  ]);
  await expect(sheet).toContainText('Left out: Under-12s');
  await sheet.getByRole('button', { name: 'Add 3 players' }).click();
  await expect(sheet).toBeHidden();

  // They land in the form, where they can still be changed.
  await expect(page.getByLabel('Player 1 name')).toHaveValue('Ade Bello');
  await expect(page.getByLabel('Player 1 number')).toHaveValue('7');
  await page.getByLabel('Player 2 number').fill('1');
  await page.getByRole('button', { name: 'Remove Tunde Bakare' }).click();
  await page.getByRole('button', { name: 'Create team' }).click();

  await expect(page).toHaveURL(/\/teams\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const teamId = page.url().split('/').pop()!;
  const roster = await send<RosterRow[]>(await clubApi(), 'get', `/api/teams/${teamId}/roster`);
  expect(squadOf(roster)).toEqual(['Ade Bello 7', 'Chidi Okafor 1']);
});

test('typing a squad, Enter goes on to the next player', async ({ page }) => {
  await page.goto('/teams/new');
  await page.getByPlaceholder('Team name…').fill('Typed FC');
  await page.getByRole('button', { name: 'Next: squad' }).click();

  await page.getByRole('button', { name: 'Add player' }).click();
  await expect(page.getByLabel('Player 1 name')).toBeFocused();
  await page.keyboard.type('Ade Bello');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Player 2 name')).toBeFocused();
  // Nothing typed yet: Enter again must not pile up empty rows.
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Player 3 name')).toHaveCount(0);

  // From an earlier row it goes to the one after, not to a new one.
  await page.getByLabel('Player 1 number').press('Enter');
  await expect(page.getByLabel('Player 2 name')).toBeFocused();
  await expect(page.getByLabel(/^Player \d+ name$/)).toHaveCount(2);
});

test('a list pasted on a team’s page adds only who isn’t there yet', async ({ page }) => {
  const { api, team } = await registerTeam(`Growing FC ${tag()}`, [
    { name: 'Ade Bello', jerseyNumber: '7' },
  ]);

  await page.goto(`/teams/${team.id}`);
  await page.getByRole('button', { name: 'Paste a list' }).click({ timeout: 60_000 });
  const sheet = page.getByRole('dialog', { name: 'Paste a squad list' });
  await sheet.getByLabel('Squad list').fill('1. ade bello\n2. Chidi Okafor\n3. Tunde Bakare');
  await expect(sheet).toContainText('Already there: ade bello');
  // Counting, until the coach says they're shirts.
  await expect(sheet.getByRole('listitem')).toHaveText([/^\W*Chidi Okafor$/, /^\W*Tunde Bakare$/]);
  await sheet.getByLabel('1, 2, 3… are shirt numbers').check();
  await expect(sheet.getByRole('listitem').first()).toHaveText(/2\s*Chidi Okafor/);
  await sheet.getByRole('button', { name: 'Add 2 players' }).click();

  await expect(sheet).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: /Tunde Bakare/ })).toContainText('#3');
  const roster = await send<RosterRow[]>(api, 'get', `/api/teams/${team.id}/roster`);
  expect(squadOf(roster)).toEqual(['Ade Bello 7', 'Chidi Okafor 2', 'Tunde Bakare 3']);
});

test('a pasted list that fails to save is kept, and can be sent again', async ({ page }) => {
  const { team } = await registerTeam(`Patchy FC ${tag()}`, []);
  let failed = false;
  await page.route(/\/players\/bulk$/, async (route) => {
    if (failed || route.request().method() !== 'POST') return route.fallback();
    failed = true;
    await route.abort();
  });
  // The team and player lists are fetched again after a failure. On a poor signal that's slow, and
  // the bad news mustn't wait for it.
  let told = () => {};
  const untilTold = new Promise<void>((resolve) => (told = resolve));
  await page.route(/\/api\/(teams\/[^/]+\/roster|players)$/, async (route) => {
    if (failed) await untilTold;
    await route.fallback();
  });

  await page.goto(`/teams/${team.id}`);
  await page.getByRole('button', { name: 'Paste a list' }).click({ timeout: 60_000 });
  const sheet = page.getByRole('dialog', { name: 'Paste a squad list' });
  await sheet.getByLabel('Squad list').fill('Ade Bello\nChidi Okafor');
  await sheet.getByRole('button', { name: 'Add 2 players' }).click();
  await expect(sheet.getByText('Could not add these players — try again')).toBeVisible({
    timeout: 20_000,
  });
  told();

  await sheet.getByRole('button', { name: 'Add 2 players' }).click();
  await expect(sheet).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: /Chidi Okafor/ })).toBeVisible();
});

test('a pasted list sent again after its answer was lost adds everyone once', async ({ page }) => {
  const { api, team } = await registerTeam(`Lost FC ${tag()}`, []);
  let signal = true;
  await page.route(/\/players\/bulk$/, async (route) => {
    if (!signal || route.request().method() !== 'POST') return route.fallback();
    signal = false;
    await route.fetch(); // The server adds them…
    await route.abort(); // …and the signal drops before the phone hears about it.
  });
  await page.goto(`/teams/${team.id}`);
  await page.getByRole('button', { name: 'Paste a list' }).click({ timeout: 60_000 });
  // Nor can the phone see for itself that they're there.
  let blocked = true;
  let looks = 0;
  await page.route(/\/api\/teams\/[^/]+\/roster$/, (route) => {
    if (signal || !blocked) return route.fallback();
    looks += 1;
    return route.abort();
  });

  const sheet = page.getByRole('dialog', { name: 'Paste a squad list' });
  await sheet.getByLabel('Squad list').fill('Ade Bello\nChidi Okafor');
  const add = sheet.getByRole('button', { name: 'Add 2 players' });
  await add.click();
  await expect(sheet.getByText('Could not add these players — try again')).toBeVisible({
    timeout: 30_000,
  });
  // It looks twice before giving up. A look that got through now would show they're all there,
  // which leaves nothing to send again.
  await expect.poll(() => looks, { timeout: 30_000 }).toBe(2);
  blocked = false;
  await add.click();

  await expect(sheet).toBeHidden({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: /Chidi Okafor/ })).toBeVisible();
  const roster = await send<RosterRow[]>(api, 'get', `/api/teams/${team.id}/roster`);
  expect(squadOf(roster)).toEqual(['Ade Bello -', 'Chidi Okafor -']);
});

test('the lineup says who’s playing, and how many', async ({ page }) => {
  const t = tag();
  await registerTeam(`Lineup Home ${t}`, [
    { name: 'Tunde Bakare', jerseyNumber: '10' },
    { name: 'Ade Bello', jerseyNumber: '2' },
    { name: 'Chidi Okafor' },
  ]);
  await registerTeam(`Lineup Away ${t}`, []);

  await page.goto('/matches/new');
  const side = (label: string) =>
    page.getByText(label, { exact: true }).locator('xpath=following-sibling::*[1]');
  await side('Home')
    .getByRole('button', { name: `Lineup Home ${t}` })
    .click({ timeout: 60_000 });
  await side('Away')
    .getByRole('button', { name: `Lineup Away ${t}` })
    .click();
  await page.getByRole('button', { name: 'Next: Lineups' }).click();

  const home = page.getByRole('group', { name: `Lineup Home ${t}` });
  await expect(home).toContainText('All 3 playing');
  await expect(page.getByText('Tap anyone who isn’t playing')).toBeVisible();
  // In shirt order, as on a team sheet: 2 before 10, and no number last.
  await expect(home.getByRole('button')).toHaveText([/Ade Bello/, /Tunde Bakare/, /Chidi Okafor/]);

  const ade = home.getByRole('button', { name: /Ade Bello/ });
  await expect(ade).toHaveAttribute('aria-pressed', 'true');
  await ade.click();
  await expect(ade).toHaveAttribute('aria-pressed', 'false');
  await expect(home).toContainText('2 of 3 playing');
});

test('a new competition is a league or a collection, and is called the same everywhere', async ({
  page,
}) => {
  const name = `Named League ${tag()}`;
  await page.goto('/competitions/new');
  await page.getByLabel('Competition name').fill(name);
  await expect(page.getByRole('button', { name: /^League/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: /^Collection/ })).toBeVisible();
  for (const gone of ['Knockout', 'Groups', 'Ladder', 'Basketball', 'Volleyball']) {
    await expect(page.getByText(gone), gone).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Create competition' }).click();

  await expect(page.getByRole('heading', { name })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('League · Football')).toBeVisible();
  await page.goto('/competitions');
  await expect(page.getByRole('link', { name })).toContainText('League · Football');
});

test.describe('without the service worker, which would fetch the next page out of reach', () => {
  test.use({ serviceWorkers: 'block' });

  for (const { what, path, next, fill, button } of [
    {
      what: 'competition',
      path: '/competitions/new',
      next: /\/competitions\/[0-9a-f-]{36}/,
      fill: 'Competition name…',
      button: 'Create competition',
    },
    {
      what: 'team',
      path: '/teams/new',
      next: /\/teams\/[0-9a-f-]{36}(\?|$)/,
      fill: 'Team name…',
      button: 'Create team',
    },
  ]) {
    test(`Create stays locked while the new ${what} opens`, async ({ page }) => {
      await page.goto(path);
      await page.getByPlaceholder(fill).fill(`Once ${tag()}`);
      if (what === 'team') await page.getByRole('button', { name: 'Next: squad' }).click();
      // A slow phone: it's made and its page asked for, but that takes a while to arrive.
      let open = () => {};
      const arrived = new Promise<void>((resolve) => (open = resolve));
      let ask = () => {};
      const asked = new Promise<void>((resolve) => (ask = resolve));
      await page.route(next, async (route) => {
        if (new URL(route.request().url()).port !== '3000') return route.fallback();
        ask();
        await arrived;
        await route.fallback();
      });

      const create = page.getByRole('button', { name: button });
      await create.click();
      await asked;
      // Long enough for the button to have come back, had nothing kept it locked. It shows a
      // spinner by then, so find it by being the last one.
      await page.waitForTimeout(500);
      await expect(page.getByRole('main').getByRole('button').last()).toBeDisabled({ timeout: 1 });

      open();
      await expect(page).toHaveURL(next, { timeout: 60_000 });
    });
  }
});
