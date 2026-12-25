import { randomUUID } from 'node:crypto';
import type { Locator } from '@playwright/test';
import { registerTeam, send } from './club-api';

/** A match between two fresh teams of the editor's club, already kicked off. */
export async function liveMatch(
  home = 'Live Home',
  away = 'Live Away',
  { homePlayers = [], ...opts }: { periodLengthMs?: number; homePlayers?: string[] } = {},
) {
  const {
    api,
    team: homeTeam,
    roster,
  } = await registerTeam(
    home,
    homePlayers.map((name) => ({ name })),
  );
  const { team: awayTeam } = await registerTeam(away, []);
  const match = await send<{ id: string }>(api, 'post', '/api/matches', {
    sport: 'FOOTBALL',
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    statTier: 'BASIC',
    startNow: true,
    homeLineup: roster.map((r) => ({ playerId: r.playerId })),
    ...opts,
  });
  return { api, matchId: match.id };
}

/**
 * A goal with no scorer named, as the "Team event" button records it, halfway through the
 * first-half `minute` the timeline shows (3 → 2:30 on the clock, which reads 3').
 */
export function goalAt(matchId: string, side: 'HOME' | 'AWAY', minute: number) {
  return {
    id: randomUUID(),
    matchId,
    type: 'goal',
    side,
    playerId: null,
    period: 1,
    clockMs: (minute - 1) * 60_000 + 30_000,
  };
}

/** Whether some of this text is hidden for want of room. */
export const cutShort = (text: Locator) =>
  text.evaluate(
    (el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1,
  );
