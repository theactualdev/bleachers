import { randomUUID } from 'node:crypto';
import { registerTeam, send } from './club-api';

/** A match between two fresh teams of the editor's club, already kicked off. */
export async function liveMatch(home = 'Live Home', away = 'Live Away') {
  const { api, team: homeTeam } = await registerTeam(home, []);
  const { team: awayTeam } = await registerTeam(away, []);
  const match = await send<{ id: string }>(api, 'post', '/api/matches', {
    sport: 'FOOTBALL',
    homeTeamId: homeTeam.id,
    awayTeamId: awayTeam.id,
    statTier: 'BASIC',
    startNow: true,
  });
  return { api, matchId: match.id };
}

/** A goal with no scorer named, as the "Team event" button records it. */
export function goalAt(matchId: string, side: 'HOME' | 'AWAY', minute: number) {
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
