import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerTeam, send } from './helpers/club-api';

/**
 * Removing events from a live match in a case the wizard's end-to-end run doesn't reach: no signal
 * on the touchline. Runs in the `editing` project as its fresh user; each test sets up its own
 * match through the API.
 */

test.describe.configure({ timeout: 120_000 });

interface EventRow {
  id: string;
  voided: boolean;
}

async function liveMatch() {
  const { api, team: home } = await registerTeam('Live Home', []);
  const { team: away } = await registerTeam('Live Away', []);
  const match = await send<{ id: string }>(api, 'post', '/api/matches', {
    sport: 'FOOTBALL',
    homeTeamId: home.id,
    awayTeamId: away.id,
    statTier: 'BASIC',
    startNow: true,
  });
  return { api, matchId: match.id };
}

/** A goal with no scorer named, as the "Team event" button records it. */
function goalAt(matchId: string, side: 'HOME' | 'AWAY', minute: number) {
  return {
    id: randomUUID(),
    matchId,
    type: 'goal',
    side,
    playerId: null,
    period: 1,
    clockMs: minute * 60_000,
  };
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
