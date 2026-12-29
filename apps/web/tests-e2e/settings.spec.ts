import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { clubApi, OWNER_STATE, send, VIEWER_STATE } from './helpers/club-api';

/**
 * Running a club: its settings, the people in it, and the links that let them in. As a user of its
 * own, with a new club for each test, so nobody else's invites are on the screen.
 */
test.use({ storageState: OWNER_STATE });

interface Invite {
  id: string;
  token: string;
  role: string;
  expiresAt: string;
}

/** A new club, and a page that has it chosen in the club switcher. */
async function newClub(context: BrowserContext, name: string) {
  const owner = await clubApi(OWNER_STATE);
  const club = await send<{ id: string; name: string }>(owner, 'post', '/api/orgs', { name });
  const api = { ctx: owner.ctx, orgId: club.id };
  await context.addInitScript((orgId) => {
    // Only the first page: after that, whatever the test itself chose.
    if (localStorage.getItem('bleachers-org')) return;
    localStorage.setItem(
      'bleachers-org',
      JSON.stringify({ state: { activeOrgId: orgId, memberships: [] }, version: 0 }),
    );
  }, club.id);
  const invite = (role: string) =>
    send<Invite>(api, 'post', `/api/orgs/${club.id}/invites`, { role });
  return { api, club, invite };
}

/** "8 Jan", as the pages write a day, in this machine's own time zone (the browser's too). */
const dayOf = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(iso));

/** Whether a tap in the middle of `target` would land on it: nothing over it, nothing cutting it off. */
const tappable = (target: Locator) =>
  target.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return !!hit && el.contains(hit);
  });

/** Whether what's behind an open menu can't be read through it. */
const solid = (menu: Locator) =>
  menu.evaluate((el) => {
    // The nearest thing with a background of its own: the list, or the panel it's in.
    for (let at: Element | null = el; at; at = at.parentElement) {
      const color = getComputedStyle(at).backgroundColor;
      const alpha = Number(/^rgba\(.*,\s*([\d.]+)\)$/.exec(color)?.[1] ?? 1);
      if (alpha > 0) return alpha === 1;
    }
    return false;
  });

async function openSettings(page: Page) {
  await page.goto('/org');
  await expect(page.getByText('Invite people')).toBeVisible({ timeout: 60_000 });
}

test('an invite shows its whole link and when it runs out, and shares from the phone', async ({
  page,
  context,
  baseURL,
}) => {
  const { api, club } = await newClub(context, 'Harbour Invites');
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    Object.assign(window, { shared });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: unknown) => void shared.push(data),
    });
  });
  await page.setViewportSize({ width: 360, height: 760 });
  await openSettings(page);
  await page.getByRole('button', { name: 'Create invite link' }).click();

  const row = page.getByRole('listitem', { name: 'Scorer invite' });
  await expect(row).toBeVisible({ timeout: 15_000 });
  const [invite] = await send<Invite[]>(api, 'get', `/api/orgs/${club.id}/invites`);
  const url = `${baseURL}/join/${invite!.token}`;
  await expect(row.getByText(new RegExp(`Expires \\w+ ${dayOf(invite!.expiresAt)}`))).toBeVisible();
  // All of it: not cut short to fit the phone.
  const link = row.getByText(url, { exact: true });
  await expect(link).toBeVisible();
  expect(await link.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // Its buttons fit beside each other, inside the card.
  const edge = await row.evaluate((el) => el.getBoundingClientRect().right);
  const last = (await row.getByRole('button', { name: 'Cancel invite' }).boundingBox())!;
  expect(last.x + last.width).toBeLessThanOrEqual(edge);

  await row.getByRole('button', { name: 'Share invite' }).click();
  const shared = await page.evaluate(
    () => (window as unknown as { shared: { text: string; url: string }[] }).shared,
  );
  expect(shared).toHaveLength(1);
  expect(shared[0]!.url).toBe(url);
  expect(shared[0]!.text).toContain('Join Harbour Invites on Bleachers as a scorer');
  expect(shared[0]!.text).toContain(dayOf(invite!.expiresAt));
});

test('one tap cancels an invite, and anyone who opens its link is told', async ({
  page,
  context,
}) => {
  const { invite } = await newClub(context, 'Cancel Club');
  const { token } = await invite('VIEWER');
  await openSettings(page);
  const row = page.getByRole('listitem', { name: 'Viewer invite' });
  await row.getByRole('button', { name: 'Cancel invite' }).click({ timeout: 15_000 });
  await expect(row).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'Invite cancelled' })).toBeVisible();

  await page.goto(`/join/${token}`);
  await expect(page.getByText('This invite was cancelled')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/ask whoever sent it for a new one/i)).toBeVisible();
  await page.getByRole('link', { name: 'Go to Bleachers' }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 30_000 });
});

test('a mistyped invite link says so, with a way out', async ({ page }) => {
  await page.goto('/join/not-a-real-invite');
  await expect(page.getByText('This invite link doesn’t work')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: 'Go to Bleachers' })).toHaveAttribute('href', '/');
});

test('losing signal doesn’t call a good invite dead, and joining opens that club', async ({
  context,
  browser,
}) => {
  const { club, invite } = await newClub(context, 'Signal Club');
  const { token } = await invite('SCORER');
  const joiner = await browser.newContext({ storageState: VIEWER_STATE });
  const page = await joiner.newPage();
  const preview = new RegExp(`/api/invites/${token}$`);
  await page.route(preview, (r) => r.abort());
  await page.goto(`/join/${token}`);
  await expect(page.getByText('Couldn’t check this invite')).toBeVisible({ timeout: 30_000 });
  // Nor does a server that's down and answers for everything.
  await page.unroute(preview);
  let asked = 0;
  await page.route(preview, (r) => {
    asked += 1;
    return r.fulfill({ status: 404, json: { message: 'Not found' } });
  });
  await page.getByRole('button', { name: 'Try again' }).click();
  // The page asks twice before it gives up. Until it has, the message can still be the last try's,
  // and its second go would find the real server below and load the invite by itself.
  await expect.poll(() => asked, { timeout: 15_000 }).toBe(2);
  await expect(page.getByText('Couldn’t check this invite')).toBeVisible();

  await page.unroute(preview);
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('button', { name: `Join ${club.name} as scorer` }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Switch club' })).toHaveText(club.name, {
    timeout: 30_000,
  });
  await joiner.close();
});

test('the club and role menus are solid, and open past the edge of their card', async ({
  page,
  context,
}) => {
  await newClub(context, 'Menu Club');
  await page.setViewportSize({ width: 375, height: 760 });
  await openSettings(page);

  // The last thing on the page, in a card that ends just below it.
  const role = page.getByRole('button', { name: 'Invite role' });
  await role.click();
  const roles = page.getByRole('listbox');
  await expect(roles).toBeVisible();
  expect(await solid(roles)).toBe(true);
  for (const name of ['Owner', 'Scorer', 'Viewer']) {
    const option = page.getByRole('option', { name });
    await expect.poll(() => tappable(option), { message: name }).toBe(true);
  }
  // The arrow keys start from the one that's chosen.
  await expect(page.getByRole('option', { name: 'Scorer' })).toBeFocused();
  await page.getByRole('option', { name: 'Viewer' }).click();
  await expect(roles).toHaveCount(0);
  await expect(role).toHaveText('Viewer');

  await page.getByRole('button', { name: 'Switch club' }).click();
  const clubs = page.getByRole('listbox');
  await expect(clubs).toBeVisible();
  expect(await solid(clubs)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(clubs).toHaveCount(0);

  // It's a club everywhere in the app.
  await expect(page.getByText('Club name')).toBeVisible();
  await expect(page.getByText(/organi[sz]ation/i)).toHaveCount(0);
});

test('the only owner isn’t offered a way out, and removing someone else asks first', async ({
  page,
  context,
}) => {
  const { api, club, invite } = await newClub(context, 'People Club');
  const { token } = await invite('SCORER');
  const joiner = await clubApi(VIEWER_STATE);
  await send(joiner, 'post', `/api/invites/${token}/accept`);
  const people = () => send<{ role: string }[]>(api, 'get', `/api/orgs/${club.id}/members`);

  await openSettings(page);
  // By email, for someone who never gave a name: an owner has to know who they'd be removing.
  await expect(page.getByText(/^e2e-viewer-/)).toBeVisible({ timeout: 15_000 });
  const remove = page.getByRole('button', { name: /^Remove e2e-viewer-/ });
  await expect(remove).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Role for / })).toHaveCount(1);
  await expect(page.getByText('Make someone else an owner before you leave.')).toBeVisible();

  await remove.click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('button', { name: 'Keep them' })).toBeFocused();
  await sheet.getByRole('button', { name: 'Keep them' }).click();
  await expect(sheet).toHaveCount(0);
  expect(await people()).toHaveLength(2);

  await remove.click();
  await sheet.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(remove).toHaveCount(0);
  expect(await people()).toHaveLength(1);
});
