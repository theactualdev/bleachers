import { cache } from 'react';
import type { Sport, MatchStatus } from '@bleachers/types';
import { API_URL } from './api-url';
import { isHalfTime } from './match-clock';
import type { MatchSummary } from './match-summary';

/** A match as a link preview shows it: the summary, plus each side's colour for the picture. */
export interface MatchCard extends MatchSummary {
  homeColor: string;
  awayColor: string;
}

interface PublicMatchResponse {
  match: {
    sport: Sport;
    status: MatchStatus;
    periodStartedAt: string | null;
    pausedElapsedMs: number;
    currentPeriod: number;
    periodLengthMs: number;
  };
  homeTeam: { name: string; colors: { primary: string } };
  awayTeam: { name: string; colors: { primary: string } };
  stats: { score: [number, number] };
}

/**
 * The public match, read on the server for its link preview. Cached for half a minute: a live
 * match moves on, but a link pasted into a busy group is fetched by every app that previews it.
 * Null for a match that doesn't exist, or when the API can't be reached.
 */
export const getMatchCard = cache(async (id: string): Promise<MatchCard | null> => {
  try {
    const res = await fetch(`${API_URL}/api/public/matches/${id}`, { next: { revalidate: 30 } });
    if (!res.ok) return null;
    const data = (await res.json()) as PublicMatchResponse;
    return {
      homeName: data.homeTeam.name,
      awayName: data.awayTeam.name,
      homeScore: data.stats.score[0],
      awayScore: data.stats.score[1],
      status: data.match.status,
      halfTime: isHalfTime(data.match),
      homeColor: data.homeTeam.colors.primary,
      awayColor: data.awayTeam.colors.primary,
    };
  } catch {
    return null;
  }
});
