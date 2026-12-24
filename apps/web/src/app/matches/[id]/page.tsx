'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { Download, ExternalLink, Pencil, Play } from 'lucide-react';
import { deriveElapsedMs, getEventType, getSportConfig } from '@bleachers/sport-engine';
import type { Sport, TeamColors } from '@bleachers/types';
import { AuthGate } from '@/components/auth-gate';
import { DeleteMatchSheet } from '@/components/delete-match-sheet';
import { EditMatchSheet } from '@/components/edit-sheets';
import { KickoffTime } from '@/components/kickoff-time';
import { MatchDeleted } from '@/components/match-deleted';
import { PageHeader } from '@/components/page-header';
import {
  useCompetition,
  useCompetitions,
  useMatchStats,
  usePlayers,
  useSetMatchCompetition,
} from '@/lib/hooks';
import { Scoreboard } from '@/components/scoring/scoreboard';
import { ShareButton } from '@/components/share-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { StatGrid } from '@/components/stat-grid';
import { Lineups } from '@/components/lineups';
import { PeriodScores, StatComparison } from '@/components/stat-comparison';
import { InlineQueryError, QueryErrorState } from '@/components/ui/query-error';
import { API_URL, ApiError } from '@/lib/api';
import { useLiveMatch } from '@/lib/live-match';
import { isHalfTime, minuteOf } from '@/lib/match-clock';
import { matchHeadline, matchShareText, type MatchSummary } from '@/lib/match-summary';
import { useCanDeleteMatch, useCanEdit } from '@/lib/org-store';
import { isInPlay, useNow } from '@/lib/use-now';
import { formatClock } from '@/lib/utils';

function MatchDetail({ id }: { id: string }) {
  // The match row is cheap, so poll it unconditionally here — that is how a
  // viewer sitting on this page sees a kickoff or a full time land. Stats are
  // heavier, so they only poll while the match is actually in play. Clock changes this phone
  // made with no signal show here too (full time, say), before the server has them.
  const {
    data: match,
    isLoading,
    isError,
    error,
    refetch,
    gone,
  } = useLiveMatch(id, {
    refetchMs: 10_000,
  });
  const inPlay = isInPlay(match?.status ?? '');
  const {
    data: stats,
    isError: statsFailed,
    refetch: refetchStats,
  } = useMatchStats(id, { refetchMs: inPlay ? 10_000 : undefined });
  const { data: players, isError: playersFailed, refetch: refetchPlayers } = usePlayers();
  // The hook is enabled-guarded on a falsy id, so an unlinked match makes no request.
  const { data: competition } = useCompetition(match?.competitionId ?? '');
  const now = useNow(match?.status === 'LIVE');
  const canEdit = useCanEdit();
  const canDelete = useCanDeleteMatch();
  const [editingDetails, setEditingDetails] = useState(false);
  const [askingDelete, setAskingDelete] = useState(false);

  if (gone) {
    return (
      <>
        <PageHeader title="Match" />
        <div className="px-4 py-2">
          <MatchDeleted />
        </div>
      </>
    );
  }

  if (isError && !match) {
    return (
      <>
        <PageHeader title="Match" />
        <div className="px-4 py-2">
          <QueryErrorState what="the match" error={error} onRetry={() => refetch()} />
        </div>
      </>
    );
  }

  if (isLoading || !match) {
    return (
      <>
        <PageHeader title="Match" />
        <div className="space-y-4 px-4 py-2">
          <Skeleton className="h-28 w-full" />
          <div className="flex gap-2">
            <Skeleton className="h-11 flex-1" />
            <Skeleton className="h-11 flex-1" />
            <Skeleton className="h-11 flex-1" />
          </div>
          <Skeleton className="h-40 w-full" />
        </div>
      </>
    );
  }

  const config = getSportConfig(match.sport);
  const nameOf = (pid: string | null) =>
    pid ? (players?.find((p) => p.id === pid)?.name ?? 'Player') : '';
  const homeColors = match.homeTeam.colors as TeamColors;
  const awayColors = match.awayTeam.colors as TeamColors;
  const homeColor = homeColors.primary;
  const awayColor = awayColors.primary;
  // What Share sends with the link: the score as it stands.
  const summary: MatchSummary = {
    homeName: match.homeTeam.name,
    awayName: match.awayTeam.name,
    homeScore: stats?.score[0] ?? 0,
    awayScore: stats?.score[1] ?? 0,
    status: match.status,
    halfTime: isHalfTime(match),
  };

  return (
    <>
      <PageHeader title="Match" eyebrow={config.name} />
      {competition && (
        <div className="px-4 pt-2">
          <Link
            href={`/competitions/${competition.id}`}
            className="text-brand text-sm font-medium hover:underline"
          >
            {competition.name}
          </Link>
        </div>
      )}
      <div className="space-y-4 px-4 py-2">
        <Scoreboard
          homeName={match.homeTeam.name}
          awayName={match.awayTeam.name}
          homeLogo={match.homeTeam.logo}
          awayLogo={match.awayTeam.logo}
          homeColors={homeColors}
          awayColors={awayColors}
          score={stats?.score}
          clockLabel={
            match.status === 'COMPLETED'
              ? 'FT'
              : match.status === 'ABANDONED'
                ? 'Abandoned'
                : match.status === 'SCHEDULED'
                  ? new Date(match.scheduledAt).toLocaleTimeString('en-GB', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : isHalfTime(match)
                    ? 'HT'
                    : formatClock(deriveElapsedMs(match, now))
          }
          periodLabel={config.name}
          live={match.status === 'LIVE'}
          homeHref={`/teams/${match.homeTeamId}`}
          awayHref={`/teams/${match.awayTeamId}`}
        />

        {/* When and where: what a parent asks first about a fixture. */}
        <div className="-mt-1 flex items-center justify-between gap-3 px-1">
          <p className="text-ink-2 min-w-0 text-sm">
            <KickoffTime iso={match.scheduledAt} className="tabnums" />
            {match.venue && <span className="text-ink-3"> · {match.venue}</span>}
          </p>
          {canEdit && (
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0"
              onClick={() => setEditingDetails(true)}
            >
              <Pencil className="h-3.5 w-3.5" /> Edit details
            </Button>
          )}
        </div>

        {stats && stats.scoreByPeriod.length > 1 && (
          <PeriodScores scores={stats.scoreByPeriod} periodLabel={config.periods.periodLabel} />
        )}

        <div className="flex gap-2">
          {(match.status === 'LIVE' ||
            match.status === 'PAUSED' ||
            match.status === 'SCHEDULED') && (
            <Link href={`/matches/${id}/live`} className="flex-1">
              <Button className="w-full">
                <Play className="h-4 w-4" /> {canEdit ? 'Score live' : 'Follow live'}
              </Button>
            </Link>
          )}
          <div className="flex-1">
            <ShareButton
              path={`/m/${id}`}
              title={matchHeadline(summary)}
              text={matchShareText(summary)}
              label="Share"
              variant="glass"
              className="w-full"
            />
          </div>
          <a href={`${API_URL}/api/public/matches/${id}/export.csv`} className="flex-1">
            <Button variant="glass" className="w-full">
              <Download className="h-4 w-4" /> CSV
            </Button>
          </a>
        </div>
        <Link
          href={`/m/${id}`}
          target="_blank"
          className="text-ink-3 hover:text-ink-1 -mt-1 flex items-center justify-center gap-1.5 text-xs"
        >
          See the public page parents get <ExternalLink className="h-3 w-3" />
        </Link>

        {canEdit && (
          <CompetitionField matchId={id} sport={match.sport} competitionId={match.competitionId} />
        )}

        {match.lineups.length > 0 && (
          <Card>
            <CardContent className="pt-5">
              <h2 className="text-eyebrow text-ink-3 mb-4">Lineups</h2>
              <Lineups
                lineups={match.lineups}
                homeName={match.homeTeam.name}
                awayName={match.awayTeam.name}
                nameOf={(pid) => nameOf(pid)}
              />
            </CardContent>
          </Card>
        )}

        {/* Said, not papered over: a 0–0 that isn't, or every scorer called "Player". */}
        {statsFailed && !stats && (
          <InlineQueryError what="the score and timeline" onRetry={() => refetchStats()} />
        )}
        {playersFailed && !players && (
          <InlineQueryError what="player names" onRetry={() => refetchPlayers()} />
        )}

        {stats && stats.timeline.length > 0 && (
          <Card>
            <CardContent className="pt-5">
              <h2 className="text-eyebrow text-ink-3 mb-3">Timeline</h2>
              <div className="space-y-1.5">
                {[...stats.timeline].reverse().map((t) => (
                  <div key={t.eventId} className="text-ink-1 flex items-center gap-2.5 text-sm">
                    <span className="text-ink-3 tabnums w-10 shrink-0 text-xs">
                      {minuteOf(match, t.clockMs, t.period)}
                    </span>
                    <span
                      className="h-4 w-1 shrink-0 rounded-full"
                      style={{ backgroundColor: t.side === 'HOME' ? homeColor : awayColor }}
                    />
                    <span className="font-medium">
                      {getEventType(config, t.type)?.label ?? t.label}
                    </span>
                    {t.playerId && (
                      <Link href={`/players/${t.playerId}`} className="text-ink-3 hover:text-ink-1">
                        · {nameOf(t.playerId)}
                      </Link>
                    )}
                    {t.isScoring && (
                      <span className="font-display tabnums text-ink-1 ml-auto text-base">
                        {t.scoreAfter[0]}–{t.scoreAfter[1]}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {stats && stats.players.length > 0 && (
          <Card>
            <CardContent className="pt-5">
              <h2 className="text-eyebrow text-ink-3 mb-4">Player stats</h2>
              <div className="space-y-4">
                {stats.players.map((p) => (
                  <div key={p.playerId}>
                    <p className="text-ink-1 mb-2 text-sm font-semibold">
                      <Link href={`/players/${p.playerId}`} className="hover:underline">
                        {nameOf(p.playerId)}
                      </Link>{' '}
                      <span className="text-ink-3 text-xs font-normal">
                        {p.side === 'HOME' ? match.homeTeam.name : match.awayTeam.name}
                      </span>
                    </p>
                    <StatGrid stats={p.stats.filter((s) => s.value !== 0)} />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {stats && (
          <Card>
            <CardContent className="pt-5">
              <h2 className="text-eyebrow text-ink-3 mb-4">Match stats</h2>
              <StatComparison
                home={stats.teamStats.HOME}
                away={stats.teamStats.AWAY}
                homeColor={homeColor}
                awayColor={awayColor}
              />
            </CardContent>
          </Card>
        )}
      </div>
      {canEdit && (
        <EditMatchSheet
          match={match}
          open={editingDetails}
          onClose={() => setEditingDetails(false)}
          onDelete={
            canDelete
              ? () => {
                  setEditingDetails(false);
                  setAskingDelete(true);
                }
              : undefined
          }
        />
      )}
      {canDelete && (
        <DeleteMatchSheet
          match={match}
          timeline={stats?.timeline}
          open={askingDelete}
          onClose={() => setAskingDelete(false)}
        />
      )}
    </>
  );
}

/**
 * Files the match under a competition after the fact, moves it to another, or takes it
 * out — how a match made before its league existed gets into the table. Same-sport
 * competitions only; the API refuses the rest. Not wrapped in a Card: the card clips
 * overflow, which would cut the dropdown off.
 */
function CompetitionField({
  matchId,
  sport,
  competitionId,
}: {
  matchId: string;
  sport: Sport;
  competitionId: string | null;
}) {
  const { data: competitions } = useCompetitions();
  const setCompetition = useSetMatchCompetition(matchId);

  // Wait for the list, so a linked match never flashes the placeholder instead of its name.
  if (!competitions) return null;
  const eligible = competitions.filter((c) => c.sport === sport);
  // Nothing to file it under and nothing to take it out of.
  if (eligible.length === 0 && !competitionId) return null;

  const current = competitionId ?? '';
  return (
    <div>
      <p className="text-eyebrow text-ink-3 mb-2">Competition</p>
      <Select
        aria-label="Competition"
        value={current}
        disabled={setCompetition.isPending}
        onChange={(next) => {
          if (next !== current) setCompetition.mutate(next || null);
        }}
        options={[
          { value: '', label: 'None' },
          ...eligible.map((c) => ({ value: c.id, label: c.name })),
        ]}
      />
      {setCompetition.isError && (
        <p className="text-negative mt-2 text-sm">
          {setCompetition.error instanceof ApiError
            ? setCompetition.error.message
            : 'Could not change the competition — try again'}
        </p>
      )}
    </div>
  );
}

export default function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <MatchDetail id={id} />
    </AuthGate>
  );
}
