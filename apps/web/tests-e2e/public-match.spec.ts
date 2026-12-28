import { expect, test } from '@playwright/test';

const SEEDED_MATCH = '20000000-0000-4000-8000-000000000001';

/**
 * Verifies the public read-only match page renders derived stats end to end
 * (web → API → sport-engine → Postgres). No authentication required.
 */
test('public match page shows teams, score, and timeline', async ({ page }) => {
  await page.goto(`/m/${SEEDED_MATCH}`);

  // Each name also heads its lineup column further down; `first()` is the scoreboard. Exact, since
  // the page's <title> ("Harbour FC 1–1 Union Athletic · Live") holds both names too.
  await expect(page.getByText('Harbour FC', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Union Athletic', { exact: true }).first()).toBeVisible();

  // The seeded match is 1–1; the scoreboard renders both goals.
  await expect(page.locator('text=Timeline')).toBeVisible();
  await expect(page.getByText('Goal').first()).toBeVisible();

  // CSV export link is present.
  await expect(page.getByRole('link', { name: 'Download CSV' })).toBeVisible();
});

const theMatch = new RegExp(`/api/public/matches/${SEEDED_MATCH}$`);
const notFound = 'This match could not be found.';

test('a parent with no signal is told so, and the match appears once it’s back', async ({
  page,
}) => {
  await page.route(theMatch, (route) => route.abort());
  await page.goto(`/m/${SEEDED_MATCH}`);

  await expect(page.getByText("Couldn't load this match")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(notFound)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();

  // Nobody presses anything.
  await page.unroute(theMatch);
  await expect(page.getByText('Harbour FC', { exact: true }).first()).toBeVisible({
    timeout: 30_000,
  });
});

test('the score stays up when the server stops answering for a while', async ({ page }) => {
  await page.goto(`/m/${SEEDED_MATCH}`);
  const team = page.getByText('Harbour FC', { exact: true }).first();
  await expect(team).toBeVisible({ timeout: 60_000 });

  let refused = 0;
  await page.route(theMatch, (route) => {
    refused += 1;
    return route.fulfill({
      status: 502,
      headers: { 'access-control-allow-origin': '*' },
      json: { code: 502, message: 'Application failed to respond' },
    });
  });
  // It asks again every ten seconds, and once more straight after a no.
  await expect.poll(() => refused, { timeout: 30_000 }).toBeGreaterThan(1);
  await page.waitForTimeout(500);
  await expect(team).toBeVisible({ timeout: 1 });
  await expect(page.getByText(notFound)).toHaveCount(0);
});

test('a link to no match says so, but a server that’s down doesn’t', async ({ page }) => {
  for (const id of ['11111111-1111-4111-8111-111111111111', 'half-a-link']) {
    await page.goto(`/m/${id}`);
    await expect(page.getByText(notFound)).toBeVisible({ timeout: 60_000 });
  }

  // What the host answers, for every address, while the API is down.
  await page.route(theMatch, (route) =>
    route.fulfill({
      status: 404,
      headers: { 'access-control-allow-origin': '*' },
      json: { code: 404, message: 'Application not found' },
    }),
  );
  await page.goto(`/m/${SEEDED_MATCH}`);
  await expect(page.getByText("Couldn't load this match")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText(notFound)).toHaveCount(0);
});
