import type { Match, Prisma, Team } from '@prisma/client';
import {
  getSportConfig,
  listSupportedSports,
  scoreOf,
  scoringEventTypes,
} from '@bleachers/sport-engine';
import type { MatchSide } from '@bleachers/types';

/**
 * Loads only the events a score is made of, for lists that show the score and no more. Scores
 * aren't stored anywhere: they're always counted from the events.
 */
export const scoringEvents = {
  where: {
    voided: false,
    type: {
      in: [...new Set(listSupportedSports().flatMap((s) => scoringEventTypes(getSportConfig(s))))],
    },
  },
  select: { type: true, side: true },
} satisfies Prisma.Match$eventsArgs;

type WithScoringEvents = Pick<Match, 'sport'> & {
  events: { type: string; side: MatchSide }[];
};

/** [home, away], from a match loaded with its scoring events. */
export function scoreFrom(m: WithScoringEvents): [number, number] {
  return scoreOf(getSportConfig(m.sport), m.events);
}

/** What a public page shows of a team. */
export function toPublicTeam(t: Team) {
  return { id: t.id, name: t.name, colors: t.colors, logo: t.logo };
}

/** One match as a row on a public page (club, team, competition): nothing about who made it. */
export function toPublicMatch(m: Match & WithScoringEvents & { homeTeam: Team; awayTeam: Team }) {
  const [homeScore, awayScore] = scoreFrom(m);
  return {
    id: m.id,
    status: m.status,
    scheduledAt: m.scheduledAt.toISOString(),
    // The clock, so a row can say half time rather than paused.
    sport: m.sport,
    periodStartedAt: m.periodStartedAt?.toISOString() ?? null,
    pausedElapsedMs: m.pausedElapsedMs,
    currentPeriod: m.currentPeriod,
    periodLengthMs: m.periodLengthMs,
    homeTeam: toPublicTeam(m.homeTeam),
    awayTeam: toPublicTeam(m.awayTeam),
    homeScore,
    awayScore,
  };
}

/** The teams and scoring events `toPublicMatch` needs. */
export const publicMatchInclude = {
  homeTeam: true,
  awayTeam: true,
  events: scoringEvents,
} satisfies Prisma.MatchInclude;

/**
 * Fixtures still coming up. One that was due over a day ago and never kicked off fell through:
 * it isn't coming up any more.
 */
export function comingUp() {
  return {
    status: 'SCHEDULED',
    scheduledAt: { gte: new Date(Date.now() - 24 * 60 * 60_000) },
  } satisfies Prisma.MatchWhereInput;
}
