'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { deriveElapsedMs, getSportConfig } from '@bleachers/sport-engine';
import type { MatchStats, MatchStatus, Sport } from '@bleachers/types';

import { KickoffTime } from '@/components/kickoff-time';
import { MatchTimeline } from '@/components/match-timeline';
import { TeamMark } from '@/components/public-match-row';
import { PeriodScores, StatComparison } from '@/components/stat-comparison';
import { QueryErrorState } from '@/components/ui/query-error';
import { ApiError, isMatchGone, publicGet } from '@/lib/api';
import { API_URL } from '@/lib/api-url';
import { clockCaption, isHalfTime, isInPlay, minuteOf } from '@/lib/match-clock';
import { useNow } from '@/lib/use-now';
import { formatClock } from '@/lib/utils';

interface PublicTeam {
  id: string;
  name: string;
  colors: { primary: string; secondary?: string };
  logo: string | null;
}

interface PublicMatch {
  match: {
    id: string;
    sport: Sport;
    status: MatchStatus;
    venue: string | null;
    scheduledAt: string;
    periodStartedAt: string | null;
    pausedElapsedMs: number;
    currentPeriod: number;
    periodLengthMs: number;
  };
  homeTeam: PublicTeam;
  awayTeam: PublicTeam;
  competition: { id: string; name: string } | null;
  playerNames: Record<string, string>;
  lineups: {
    id: string;
    side: 'HOME' | 'AWAY';
    playerId: string;
    isStarter: boolean;
    jerseyNumberOverride: string | null;
  }[];
  stats: MatchStats;
}

/**
 * The match, or null when the API says the link leads to none. Anything else is a failure, thrown
 * so that a score already on screen stays there.
 */
async function getPublicMatch(id: string): Promise<PublicMatch | null> {
  try {
    return await publicGet<PublicMatch>(`/api/public/matches/${id}`);
  } catch (error) {
    // 400 is a link with part of it missing.
    if (isMatchGone(error) || (error instanceof ApiError && error.status === 400)) return null;
    throw error;
  }
}

/** The public match page's body: fetched in the browser and refreshed while the match runs. */
export function PublicMatchView({ id }: { id: string }) {
  const { data, errorUpdateCount, fetchStatus, refetch } = useQuery({
    queryKey: ['public-match', id],
    queryFn: () => getPublicMatch(id),
    // The whole point of this page: a shared link that moves on its own.
    //
    // Gated on "not finished", NOT on isInPlay: a viewer who opens the link
    // before kickoff is the common case, and an in-play-only gate could never
    // turn itself back on to reveal it — React Query tears the interval down
    // the moment the predicate goes false and only re-evaluates on a query
    // update. COMPLETED and ABANDONED are terminal in the clock engine, so
    // stopping there is safe and keeps finished matches from polling forever.
    refetchInterval: (q) => {
      if (q.state.data === null) return false;
      const status = q.state.data?.match.status;
      if (!status) return 10_000;
      return status === 'COMPLETED' || status === 'ABANDONED' ? false : 10_000;
    },
  });
  const now = useNow(data?.match.status === 'LIVE');

  if (data === null)
    return <div className="text-ink-3 p-8 text-center text-sm">This match could not be found.</div>;
  if (!data) {
    // Once it has failed, later tries don't bring "Loading" back: it would blink every ten seconds.
    if (errorUpdateCount === 0 && fetchStatus !== 'paused')
      return <div className="text-ink-3 p-8 text-center text-sm">Loading match…</div>;
    return (
      <div className="mx-auto max-w-2xl px-4 py-5">
        <QueryErrorState
          what="this match"
          reason="Check your signal. We’ll keep trying, so it’ll appear here by itself."
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  const { match, homeTeam, awayTeam, playerNames, stats } = data;
  const config = getSportConfig(match.sport);

  const live = match.status === 'LIVE';
  return (
    <div className="mx-auto max-w-2xl px-4 py-5">
      <header className="mb-4 flex items-center justify-between">
        <span className="font-display text-ink-1 text-lg font-bold uppercase tracking-tight">
          Bleachers
        </span>
        <span
          className={`text-eyebrow rounded-pill inline-flex items-center gap-1.5 px-2.5 py-1 ${
            live
              ? 'text-live border-live/30 bg-live/10 border'
              : 'text-ink-2 border-hairline bg-glass border'
          }`}
        >
          {live && <span className="bg-live h-1.5 w-1.5 animate-pulse rounded-full" />}
          {isHalfTime(match) ? (
            'Half time'
          ) : isInPlay(match.status) ? (
            `${formatClock(deriveElapsedMs(match, now))} · ${clockCaption(match, deriveElapsedMs(match, now))}`
          ) : match.status === 'COMPLETED' ? (
            'FT'
          ) : match.status === 'SCHEDULED' ? (
            <KickoffTime iso={match.scheduledAt} />
          ) : (
            match.status
          )}
        </span>
      </header>

      <div className="glass rim relative overflow-hidden rounded-xl p-4 sm:p-5">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 opacity-40 blur-2xl"
          style={{
            background: `radial-gradient(60% 100% at 12% 100%, ${homeTeam.colors.primary}, transparent 70%), radial-gradient(60% 100% at 88% 100%, ${awayTeam.colors.primary}, transparent 70%)`,
          }}
        />
        <div className="relative grid grid-cols-[1fr_auto_1fr] items-start gap-2 sm:items-center sm:gap-3">
          <div className="flex min-w-0 flex-col items-center gap-1.5 sm:flex-row sm:gap-2">
            <TeamMark team={homeTeam} className="h-7 w-7 shrink-0" />
            <span className="text-ink-1 line-clamp-2 min-w-0 max-w-full break-words text-center text-sm font-semibold leading-tight sm:text-left sm:text-base">
              {homeTeam.name}
            </span>
          </div>
          <div className="font-display tabnums text-ink-1 text-score flex items-center gap-2 self-center leading-none">
            {match.status === 'SCHEDULED' ? (
              // Not played yet: no 0–0 it hasn't got.
              <span className="text-ink-3 text-3xl">v</span>
            ) : (
              <>
                {stats.score[0]} <span className="text-ink-3 text-3xl">·</span> {stats.score[1]}
              </>
            )}
          </div>
          <div className="flex min-w-0 flex-col items-center gap-1.5 sm:flex-row-reverse sm:gap-2">
            <TeamMark team={awayTeam} className="h-7 w-7 shrink-0" />
            <span className="text-ink-1 line-clamp-2 min-w-0 max-w-full break-words text-center text-sm font-semibold leading-tight sm:text-right sm:text-base">
              {awayTeam.name}
            </span>
          </div>
        </div>
        {match.venue && (
          <p className="text-ink-3 relative mt-4 text-center text-xs">{match.venue}</p>
        )}
      </div>

      {data.competition && (
        <Link
          href={`/c/${data.competition.id}`}
          className="glass rim ease-spring mt-3 flex items-center justify-between gap-3 rounded-xl px-4 py-3 transition-all duration-200 active:scale-[0.99]"
        >
          <span className="text-ink-1 truncate text-sm font-semibold">
            {data.competition.name} table
          </span>
          <span className="text-ink-3 shrink-0 text-xs" aria-hidden="true">
            Table and top scorers ›
          </span>
        </Link>
      )}

      {stats.scoreByPeriod.length > 1 && (
        <div className="mt-3">
          <PeriodScores scores={stats.scoreByPeriod} periodLabel={config.periods.periodLabel} />
        </div>
      )}

      {stats.timeline.length > 0 && (
        <section className="glass rim mt-4 rounded-xl p-5">
          <h2 className="text-eyebrow text-ink-3 mb-3">Timeline</h2>
          <MatchTimeline
            timeline={stats.timeline}
            config={config}
            nameOf={(pid) => playerNames[pid] ?? 'Player'}
            minute={(t) => minuteOf(match, t.clockMs, t.period)}
            homeColor={homeTeam.colors.primary}
            awayColor={awayTeam.colors.primary}
          />
        </section>
      )}

      {data.lineups.length > 0 && (
        <section className="glass rim mt-4 rounded-xl p-5">
          <h2 className="text-eyebrow text-ink-3 mb-3">Lineups</h2>
          <div className="grid grid-cols-2 gap-4">
            {(['HOME', 'AWAY'] as const).map((side) => (
              <div key={side} className="min-w-0">
                <p className="text-ink-1 mb-2 truncate text-sm font-semibold">
                  {side === 'HOME' ? homeTeam.name : awayTeam.name}
                </p>
                <ul className="space-y-1.5">
                  {data.lineups
                    .filter((l) => l.side === side)
                    .sort((a, b) => Number(b.isStarter) - Number(a.isStarter))
                    .map((l) => (
                      <li
                        key={l.id}
                        className={`flex items-baseline gap-2 text-sm ${l.isStarter ? 'text-ink-2' : 'text-ink-3'}`}
                      >
                        <span className="tabnums text-ink-3 w-6 shrink-0 text-xs">
                          {l.jerseyNumberOverride ?? ''}
                        </span>
                        <span className="truncate">{playerNames[l.playerId] ?? 'Player'}</span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="glass rim mt-4 rounded-xl p-5">
        <h2 className="text-eyebrow text-ink-3 mb-3">Match stats</h2>
        <StatComparison
          home={stats.teamStats.HOME}
          away={stats.teamStats.AWAY}
          homeColor={homeTeam.colors.primary}
          awayColor={awayTeam.colors.primary}
        />
      </section>

      <div className="text-ink-2 mt-5 flex items-center justify-center gap-4 text-sm">
        <a
          className="text-brand font-medium hover:underline"
          href={`${API_URL}/api/public/matches/${id}/export.csv`}
        >
          Download CSV
        </a>
        <Link className="text-ink-3 hover:underline" href="/">
          Open Bleachers
        </Link>
      </div>
    </div>
  );
}
