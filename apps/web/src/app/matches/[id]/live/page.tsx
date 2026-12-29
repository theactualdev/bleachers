'use client';

import { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Flag, Pause, Play, RotateCcw, Timer, XCircle } from 'lucide-react';
import type { ChainPrompt, SportConfig, TimelineLine } from '@bleachers/sport-engine';
import {
  canRecordInteractive,
  deriveElapsedMs,
  getChainedPrompts,
  getEventType,
  getSportConfig,
  withFollowUps,
} from '@bleachers/sport-engine';
import type { MatchEvent, MatchSide, TeamColors } from '@bleachers/types';
import { AuthGate } from '@/components/auth-gate';
import { usePlayers } from '@/lib/hooks';
import { useLiveMatch, type ClockChange } from '@/lib/live-match';
import { clockCaption, isHalfTime, isInPlay, minuteOf } from '@/lib/match-clock';
import { matchHeadline, matchShareText, type MatchSummary } from '@/lib/match-summary';
import { keepPages } from '@/lib/offline/pages';
import { useActiveRole, useCanDeleteMatch } from '@/lib/org-store';
import { canEditAs } from '@/lib/roles';
import { useScreenOn } from '@/lib/screen-on';
import { useNow } from '@/lib/use-now';
import { newestFirst, useLiveScoring } from '@/lib/scoring';
import { Scoreboard } from '@/components/scoring/scoreboard';
import { EventPicker } from '@/components/scoring/event-picker';
import { ChainDialog, type ChainPlayer } from '@/components/scoring/chain-dialog';
import { RemoveEventSheet } from '@/components/scoring/remove-event-sheet';
import { DeleteMatchSheet } from '@/components/delete-match-sheet';
import { KickoffTime } from '@/components/kickoff-time';
import { MatchDeleted } from '@/components/match-deleted';
import { EventNames } from '@/components/match-timeline';
import { ShareButton } from '@/components/share-button';
import { Avatar } from '@/components/ui/avatar';
import { Button, buttonVariants } from '@/components/ui/button';
import { Spinner } from '@/components/ui/misc';
import { InlineQueryError, QueryErrorState } from '@/components/ui/query-error';
import { cn, formatClock } from '@/lib/utils';

interface Selection {
  side: MatchSide;
  playerId: string | null;
  label: string;
}

function LiveScoring({ id }: { id: string }) {
  const router = useRouter();
  const { data: match, isLoading, isError, error, refetch, act, gone } = useLiveMatch(id);
  const { data: players, isError: playersFailed, refetch: refetchPlayers } = usePlayers();
  const sport = match?.sport ?? 'FOOTBALL';
  const tier = match?.statTier ?? 'BASIC';
  const config = useMemo(() => getSportConfig(sport), [sport]);

  const scoring = useLiveScoring(id, sport, tier);
  const { events, stats, record, undoLast, voidEvent } = scoring;

  /**
   * Recording is only legitimate mid-match — the same predicate the API enforces on interactive
   * record/undo. It has to be checked here too: taps reach the server through the offline batch
   * endpoint, which stays status-exempt by design (late syncs are legitimate), so nothing else
   * would stop a tap after full time.
   *
   * And only for the club's scorers: a viewer can follow along here, but the server refuses their
   * taps, which would otherwise sit in the offline queue for good.
   */
  const status = match?.status ?? 'SCHEDULED';
  const role = useActiveRole();
  const canEdit = canEditAs(role);
  const canScore = canRecordInteractive(status) && canEdit;
  // Null until the caller's memberships load; no notice for a scorer meanwhile.
  const viewing = role === 'VIEWER';

  // Through a stoppage too, but not half time: the phone can sleep until the second half.
  const deleted = gone || scoring.gone;
  useScreenOn(canScore && !deleted && !!match && !isHalfTime(match));

  // So the app can start again here with no signal, straight to this page or from its icon. A query
  // because one that can't get through waits for signal and tries again.
  useQuery({
    queryKey: ['pages-kept', id],
    queryFn: () => keepPages(['/', `/matches/${id}/live`]),
    enabled: !!match && status !== 'COMPLETED' && status !== 'ABANDONED',
    staleTime: Infinity,
    retry: true,
  });

  /**
   * The clock is derived, never counted: elapsed time is re-computed each second from the
   * server's timestamps, so a reload, a locked phone or a throttled tab resumes on the true
   * minute instead of 00:00.
   */
  const now = useNow(status === 'LIVE');
  const elapsedMs = match ? deriveElapsedMs(match, now) : 0;
  const period = match?.currentPeriod ?? 1;
  const running = status === 'LIVE';

  // Two-tap confirms for lifecycle actions that can't be taken back.
  const [confirming, setConfirming] = useState<null | 'END_PERIOD' | 'END'>(null);
  // Abandoning asks in words, in its own panel: the icon sits right beside Full time.
  const [askingAbandon, setAskingAbandon] = useState(false);
  // One started by mistake never happened, so an owner can delete it rather than abandon it.
  const canDelete = useCanDeleteMatch();
  const [askingDelete, setAskingDelete] = useState(false);
  // A clock change the match couldn't make. Nothing to do with signal: with none, changes queue.
  const [clockError, setClockError] = useState<string | null>(null);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(null), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  const [selection, setSelection] = useState<Selection | null>(null);
  // The timeline row the scorer tapped, waiting on "Remove this event?".
  const [removing, setRemoving] = useState<TimelineLine<MatchEvent> | null>(null);
  // What Undo just took back, said for a few seconds. New each time, so the same words twice in a
  // row still restart the clock.
  const [undone, setUndone] = useState<{ text: string } | null>(null);
  useEffect(() => {
    if (!undone) return;
    const t = setTimeout(() => setUndone(null), 4000);
    return () => clearTimeout(t);
  }, [undone]);
  const [chain, setChain] = useState<{
    prompt: ChainPrompt;
    parentSide: MatchSide;
    parentPlayerId: string | null;
  } | null>(null);

  const nameOf = (pid: string) => players?.find((p) => p.id === pid)?.name ?? 'Player';
  const photoOf = (pid: string) => players?.find((p) => p.id === pid)?.photo ?? null;
  const lineupFor = (side: MatchSide) =>
    (match?.lineups ?? [])
      .filter((l) => l.side === side)
      .map((l) => ({
        playerId: l.playerId,
        name: nameOf(l.playerId),
        jersey: l.jerseyNumberOverride,
        photo: photoOf(l.playerId),
      }));

  if (deleted) {
    return (
      <div className="flex min-h-dvh items-center justify-center px-4">
        <MatchDeleted />
      </div>
    );
  }

  if (isError && !match) {
    return (
      <div className="flex min-h-dvh items-center justify-center px-4">
        <QueryErrorState what="the match" error={error} onRetry={() => refetch()} />
      </div>
    );
  }

  if (isLoading || !match) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  const halfTime = isHalfTime(match);
  const minute = (e: Pick<MatchEvent, 'clockMs' | 'period'>) =>
    minuteOf(match, e.clockMs, e.period);

  /** Kick-off, pause, half time, full time: applied here at once, sent when there's signal. */
  async function changeClock(change: ClockChange, then?: () => void) {
    setClockError(null);
    try {
      await act(change);
      then?.();
    } catch (e) {
      setClockError(e instanceof Error ? e.message : 'That didn’t work. Try again.');
    }
  }

  function undo() {
    const event = undoLast();
    setUndone({
      text: event
        ? `Removed ${describeLine({ event, followUp: null }, config, nameOf, minute)}`
        : 'Nothing to undo',
    });
  }

  const homeColors = match.homeTeam.colors as TeamColors;
  const awayColors = match.awayTeam.colors as TeamColors;
  const homeColor = homeColors.primary;
  const awayColor = awayColors.primary;
  // What Share sends with the link: the score as it stands.
  const summary: MatchSummary = {
    homeName: match.homeTeam.name,
    awayName: match.awayTeam.name,
    homeScore: stats.score[0],
    awayScore: stats.score[1],
    status: match.status,
    halfTime: isHalfTime(match),
  };

  async function onPickEvent(eventTypeId: string) {
    if (!selection || !canScore) return;
    const def = getEventType(config, eventTypeId);
    await record({
      type: eventTypeId,
      side: selection.side,
      playerId: selection.playerId,
      period,
      clockMs: elapsedMs,
      requiresPlayer: def?.requiresPlayer ?? true,
    });
    const activeSide = selection.side;
    const activePlayer = selection.playerId;
    setSelection(null);
    // Chained prompt (e.g. Goal → assist).
    const prompts = getChainedPrompts(config, eventTypeId);
    if (prompts.length > 0) {
      setChain({ prompt: prompts[0]!, parentSide: activeSide, parentPlayerId: activePlayer });
    }
  }

  async function onChainAnswer(playerId: string) {
    if (!chain || !canScore) return;
    const side =
      chain.prompt.side === 'SAME'
        ? chain.parentSide
        : chain.parentSide === 'HOME'
          ? 'AWAY'
          : 'HOME';
    const def = getEventType(config, chain.prompt.recordsEventType);
    await record({
      type: chain.prompt.recordsEventType,
      side,
      playerId,
      period,
      clockMs: elapsedMs,
      requiresPlayer: def?.requiresPlayer ?? true,
    });
    setChain(null);
  }

  const chainPlayers: ChainPlayer[] = chain
    ? lineupFor(
        chain.prompt.side === 'SAME'
          ? chain.parentSide
          : chain.parentSide === 'HOME'
            ? 'AWAY'
            : 'HOME',
      )
        .filter((p) => p.playerId !== chain.parentPlayerId)
        .map((p) => ({ playerId: p.playerId, name: p.name, jersey: p.jersey, photo: p.photo }))
    : [];

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Top bar */}
      <div className="glass sticky top-0 z-10 flex items-center justify-between rounded-b-2xl border-x-0 border-t-0 px-3 py-2.5">
        <Link
          href="/"
          className="text-ink-2 hover:bg-glass hover:text-ink-1 rounded-full p-2 transition-colors"
          aria-label="Back"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            aria-label={running ? 'Pause match' : 'Resume match'}
            disabled={!isInPlay(status) || !canEdit}
            onClick={() => changeClock({ action: running ? 'PAUSE' : 'RESUME' })}
          >
            {running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </Button>
          <Button variant="ghost" size="sm" disabled={!canScore} onClick={undo}>
            <RotateCcw className="h-4 w-4" /> Undo
          </Button>
          <Button
            variant={confirming === 'END' ? 'brand' : 'ghost'}
            size="sm"
            disabled={!isInPlay(status) || !canEdit}
            onClick={() => {
              if (confirming !== 'END') return setConfirming('END');
              void changeClock({ action: 'END' }, () => router.push(`/matches/${id}`));
            }}
          >
            <Flag className="h-4 w-4" /> {confirming === 'END' ? 'Confirm FT' : 'Full time'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label="Abandon match"
            aria-expanded={askingAbandon}
            disabled={status === 'COMPLETED' || status === 'ABANDONED' || !canEdit}
            onClick={() => setAskingAbandon((a) => !a)}
          >
            <XCircle className={cn('h-4 w-4', askingAbandon && 'text-negative')} />
          </Button>
        </div>
      </div>

      {/* Room at the end for the last row to scroll clear of the notices down there. */}
      <div className="space-y-4 p-3 pb-36">
        {askingAbandon && (
          <div
            role="alertdialog"
            aria-labelledby="abandon-title"
            aria-describedby="abandon-hint"
            className="glass-strong rim space-y-3 rounded-xl p-4"
            onKeyDown={(e) => e.key === 'Escape' && setAskingAbandon(false)}
          >
            <div>
              <p id="abandon-title" className="text-ink-1 font-semibold">
                Abandon this match?
              </p>
              <p id="abandon-hint" className="text-ink-3 mt-1 text-sm">
                It stops here without a result, and can’t be restarted.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="glass"
                className="flex-1"
                autoFocus
                onClick={() => setAskingAbandon(false)}
              >
                Keep playing
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                onClick={() => {
                  setAskingAbandon(false);
                  void changeClock({ action: 'ABANDON' }, () => router.push(`/matches/${id}`));
                }}
              >
                Abandon the match
              </Button>
            </div>
            {canDelete && (
              <div className="border-hairline flex items-center justify-between gap-3 border-t pt-3">
                <p className="text-ink-3 text-sm">Started by mistake?</p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-negative hover:text-negative shrink-0"
                  onClick={() => {
                    setAskingAbandon(false);
                    setAskingDelete(true);
                  }}
                >
                  Delete it instead
                </Button>
              </div>
            )}
          </div>
        )}

        <Scoreboard
          homeName={match.homeTeam.name}
          awayName={match.awayTeam.name}
          homeLogo={match.homeTeam.logo}
          awayLogo={match.awayTeam.logo}
          homeColors={homeColors}
          awayColors={awayColors}
          score={stats.score}
          clockLabel={formatClock(elapsedMs)}
          periodLabel={clockCaption(match, elapsedMs)}
        />

        {/* When and where, and the way to change it: a saved match's card opens this screen. */}
        <div className="-mt-2 flex items-center justify-between gap-2 pl-1">
          <p className="text-ink-2 min-w-0 truncate text-sm">
            <KickoffTime iso={match.scheduledAt} className="tabnums" />
            {match.venue && <span className="text-ink-3"> · {match.venue}</span>}
          </p>
          <div className="flex shrink-0 items-center">
            <ShareButton
              path={`/m/${id}`}
              title={matchHeadline(summary)}
              text={matchShareText(summary)}
              ariaLabel="Share match"
              variant="ghost"
              size="sm"
            />
            <Link
              href={`/matches/${id}`}
              className={buttonVariants({ variant: 'ghost', size: 'sm' })}
            >
              Match details
            </Link>
          </div>
        </div>

        {/* Scoring is closed unless the match is in play. Say why, and offer the way out. */}
        {(!canRecordInteractive(status) || viewing) && (
          <div className="space-y-2">
            <p className="glass text-ink-2 rounded-md px-3 py-2.5 text-center text-sm">
              {viewing
                ? 'You’re following this match. Only the club’s scorers can record events.'
                : status === 'COMPLETED'
                  ? 'Full time — scoring is closed for this match.'
                  : status === 'ABANDONED'
                    ? 'This match was abandoned — scoring is closed.'
                    : 'Kick off to start recording events.'}
            </p>
            {status === 'SCHEDULED' && canEdit && (
              <Button
                size="lg"
                className="w-full"
                onClick={() => changeClock({ action: 'KICKOFF' })}
              >
                <Play className="h-5 w-5" /> Kick off
              </Button>
            )}
          </div>
        )}

        {/*
         * Outside the notice branch above on purpose: every lifecycle control (pause, resume,
         * half time, full time, abandon) is only tappable while the match IS in play, which is
         * exactly when that branch is unmounted. Nested here, a refused change would be
         * silent — no toast layer exists to catch it.
         */}
        {clockError && <p className="text-negative text-center text-xs">{clockError}</p>}
        {playersFailed && !players && (
          <InlineQueryError what="player names" onRetry={() => refetchPlayers()} />
        )}

        {/*
         * Half time stops the clock at the second half's start (45:00, or 30:00 in a match of
         * 30-minute halves) whatever stoppage was played, and the break lasts until the scorer
         * kicks the second half off. A labelled two-tap, like full time: it can't be taken back.
         */}
        {canEdit &&
          isInPlay(status) &&
          (halfTime ? (
            <Button size="lg" className="w-full" onClick={() => changeClock({ action: 'RESUME' })}>
              <Play className="h-5 w-5" /> Kick off the second half
            </Button>
          ) : period < config.periods.regulationCount ? (
            <Button
              variant={confirming === 'END_PERIOD' ? 'brand' : 'outline'}
              className="w-full"
              onClick={() => {
                if (confirming !== 'END_PERIOD') return setConfirming('END_PERIOD');
                setConfirming(null);
                void changeClock({ action: 'END_PERIOD' });
              }}
            >
              <Timer className="h-4 w-4" />
              {confirming === 'END_PERIOD' ? 'Confirm half time' : 'Half time'}
            </Button>
          ) : null)}

        {/* Two-tap: tap a player (or Team), then an event */}
        <div className="grid grid-cols-2 gap-3">
          <SideColumn
            side="HOME"
            teamName={match.homeTeam.name}
            logo={match.homeTeam.logo}
            colors={homeColors}
            players={lineupFor('HOME')}
            disabled={!canScore}
            onSelect={(sel) => setSelection(sel)}
          />
          <SideColumn
            side="AWAY"
            teamName={match.awayTeam.name}
            logo={match.awayTeam.logo}
            colors={awayColors}
            players={lineupFor('AWAY')}
            disabled={!canScore}
            onSelect={(sel) => setSelection(sel)}
          />
        </div>

        <Timeline
          events={events}
          config={config}
          nameOf={nameOf}
          minute={minute}
          homeColor={homeColor}
          awayColor={awayColor}
          onSelect={canScore ? setRemoving : undefined}
        />
      </div>

      <RemoveEventSheet
        open={!!removing}
        description={removing ? describeLine(removing, config, nameOf, minute) : ''}
        followUp={removing?.followUp ? followUpLabel(removing.followUp, config) : undefined}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          // Its assist too, which would otherwise be left counting for a goal that isn't there.
          if (removing?.followUp) void voidEvent(removing.followUp);
          if (removing) void voidEvent(removing.event);
          setRemoving(null);
        }}
        onRemoveFollowUp={() => {
          if (removing?.followUp) void voidEvent(removing.followUp);
          setRemoving(null);
        }}
      />

      {canDelete && (
        <DeleteMatchSheet
          match={match}
          timeline={scoring.loaded ? stats.timeline : undefined}
          open={askingDelete}
          onClose={() => setAskingDelete(false)}
        />
      )}

      <EventPicker
        config={config}
        tier={tier}
        forTeam={selection?.playerId === null}
        open={!!selection}
        subtitle={selection?.label ?? ''}
        onPick={onPickEvent}
        onClose={() => setSelection(null)}
      />
      <ChainDialog
        prompt={chain?.prompt ?? null}
        players={chainPlayers}
        onAnswer={onChainAnswer}
        onSkip={() => setChain(null)}
      />

      {/* Always here, so a screen reader hears it change. Out of the way of taps. */}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-30 flex justify-center px-4"
      >
        {undone && (
          <p className="glass-strong rim text-ink-1 rounded-pill px-4 py-2.5 text-center text-sm font-medium">
            {undone.text}
          </p>
        )}
      </div>
    </div>
  );
}

function SideColumn({
  side,
  teamName,
  logo,
  colors,
  players,
  disabled,
  onSelect,
}: {
  side: MatchSide;
  teamName: string;
  logo?: string | null;
  colors: TeamColors;
  players: { playerId: string; name: string; jersey: string | null; photo: string | null }[];
  disabled: boolean;
  onSelect: (sel: Selection) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Avatar src={logo} name={teamName} color={colors} size="sm" shape="square" />
        <span className="text-ink-1 truncate text-sm font-semibold">{teamName}</span>
      </div>
      <button
        disabled={disabled}
        onClick={() => onSelect({ side, playerId: null, label: `${teamName} · team event` })}
        className="text-ink-3 hover:bg-glass hover:text-ink-2 border-hairline w-full rounded-md border border-dashed py-2 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-40"
      >
        Team event
      </button>
      <div className="grid grid-cols-2 gap-2">
        {players.map((p) => (
          <button
            key={p.playerId}
            disabled={disabled}
            onClick={() => onSelect({ side, playerId: p.playerId, label: `${p.name}` })}
            className="glass ease-spring flex h-24 flex-col items-center justify-center gap-1 rounded-md px-1 text-center transition-all duration-200 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
          >
            <Avatar src={p.photo} name={p.jersey ?? p.name} size="sm" />
            {p.jersey && (
              <span className="font-display text-ink-1 text-xs font-bold leading-none">
                {p.jersey}
              </span>
            )}
            <span className="text-ink-2 line-clamp-2 text-[11px] leading-tight">{p.name}</span>
          </button>
        ))}
        {players.length === 0 && (
          <p className="text-ink-3 col-span-2 text-center text-xs">No lineup</p>
        )}
      </div>
    </div>
  );
}

type MinuteOf = (e: Pick<MatchEvent, 'clockMs' | 'period'>) => string;

/** What a follow-up is called mid-sentence: "assist". */
const followUpLabel = (e: MatchEvent, config: SportConfig) =>
  (getEventType(config, e.type)?.label ?? e.type).toLowerCase();

/** "Goal · Ade Bello (assist Chidi Okafor) · 12'": one line in words, so there's no doubt which. */
function describeLine(
  { event, followUp }: TimelineLine<MatchEvent>,
  config: SportConfig,
  nameOf: (id: string) => string,
  minute: MinuteOf,
) {
  const parts = [getEventType(config, event.type)?.label ?? event.type];
  if (event.playerId) parts.push(nameOf(event.playerId));
  if (followUp) {
    const by = followUp.playerId ? ` ${nameOf(followUp.playerId)}` : '';
    parts.push(`${parts.pop()} (${followUpLabel(followUp, config)}${by})`);
  }
  parts.push(minute(event));
  return parts.join(' · ');
}

const TIMELINE_ROWS = 20;

function Timeline({
  events,
  config,
  nameOf,
  minute,
  homeColor,
  awayColor,
  onSelect,
}: {
  events: MatchEvent[];
  config: SportConfig;
  nameOf: (id: string) => string;
  minute: MinuteOf;
  homeColor: string;
  awayColor: string;
  /** Set while the match can be scored: rows become buttons that offer to remove the event. */
  onSelect?: (line: TimelineLine<MatchEvent>) => void;
}) {
  const labelOf = (type: string) => getEventType(config, type)?.label ?? type;
  // Newest first, and the newest 20 until asked: an early mistake in a long ADVANCED match has to
  // stay reachable, since any row can be removed.
  const [showAll, setShowAll] = useState(false);
  const all = withFollowUps(config, newestFirst(events));
  const rows = showAll ? all : all.slice(0, TIMELINE_ROWS);

  if (rows.length === 0) {
    return (
      <p className="text-ink-3 py-6 text-center text-sm">No events yet — tap a player to start.</p>
    );
  }
  return (
    <div className="space-y-1.5">
      <p className="text-eyebrow text-ink-3 px-1">Timeline</p>
      {rows.map((line) => {
        const { event: e, followUp } = line;
        const content = (
          <>
            <span className="text-ink-3 tabnums w-10 shrink-0 text-xs">{minute(e)}</span>
            <span
              className="h-5 w-1 shrink-0 rounded-full"
              style={{ backgroundColor: e.side === 'HOME' ? homeColor : awayColor }}
            />
            <EventNames
              label={labelOf(e.type)}
              player={e.playerId && nameOf(e.playerId)}
              followUp={
                followUp && {
                  label: labelOf(followUp.type),
                  player: followUp.playerId && nameOf(followUp.playerId),
                }
              }
            />
          </>
        );
        const rowClass =
          'glass text-ink-1 flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm';
        return onSelect ? (
          <button
            key={e.id}
            type="button"
            onClick={() => onSelect(line)}
            aria-label={`Remove ${describeLine(line, config, nameOf, minute)}`}
            className={cn(rowClass, 'ease-spring transition-all duration-200 active:scale-[0.99]')}
          >
            {content}
          </button>
        ) : (
          <div key={e.id} className={rowClass}>
            {content}
          </div>
        );
      })}
      {!showAll && all.length > TIMELINE_ROWS && (
        <Button variant="ghost" size="sm" className="w-full" onClick={() => setShowAll(true)}>
          Show all {all.length} events
        </Button>
      )}
    </div>
  );
}

export default function LiveMatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <LiveScoring id={id} />
    </AuthGate>
  );
}
