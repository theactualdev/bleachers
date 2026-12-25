import {
  applyClockAction,
  ClockTransitionError,
  formatMatchMinute,
  getSportConfig,
  isBreak,
  periodStartMs,
  periodTiming,
  type MatchClockState,
  type PeriodTiming,
} from '@bleachers/sport-engine';
import type { ClockActionRequest, Sport } from '@bleachers/types';

/** What a screen needs from a match to run its clock: the state, and how long its halves are. */
export interface ClockFields extends MatchClockState {
  sport: Sport;
  periodLengthMs: number;
}

/** A clock change made on this phone that the server hasn't confirmed yet. */
export interface QueuedClockAction {
  /** Local key only: the server tells a repeat by the state it finds, not by this. */
  id: string;
  matchId: string;
  action: ClockActionRequest['action'];
  period?: number;
  /** When the scorer tapped it, by this phone's clock. */
  tappedAt: number;
}

export function timingOf(m: Pick<ClockFields, 'sport' | 'periodLengthMs'>): PeriodTiming {
  return periodTiming(getSportConfig(m.sport).periods, m.periodLengthMs);
}

/**
 * The match as this phone knows it: the server's copy with the clock changes still queued here
 * applied on top, each at the moment it was tapped. One the server's copy already shows (it got
 * there first) is no longer a legal change, and is passed over.
 */
export function withQueuedClock<T extends ClockFields>(match: T, queued: QueuedClockAction[]): T {
  if (queued.length === 0) return match;
  const timing = timingOf(match);
  let state: MatchClockState = match;
  for (const q of [...queued].sort((a, b) => a.tappedAt - b.tappedAt)) {
    try {
      state = applyClockAction(state, { action: q.action, period: q.period }, q.tappedAt, timing);
    } catch (error) {
      if (!(error instanceof ClockTransitionError)) throw error;
    }
  }
  return {
    ...match,
    status: state.status,
    periodStartedAt: state.periodStartedAt,
    pausedElapsedMs: state.pausedElapsedMs,
    currentPeriod: state.currentPeriod,
  };
}

/** LIVE or PAUSED — the states where clocks tick and surfaces poll. */
export function isInPlay(status: string): boolean {
  return status === 'LIVE' || status === 'PAUSED';
}

/** Between the halves: the first has been ended and the second hasn't kicked off. */
export function isHalfTime(m: ClockFields): boolean {
  return isBreak(m, timingOf(m));
}

/** A moment of this match as football writes it: 1', 30+2'. */
export function minuteOf(
  m: Pick<ClockFields, 'sport' | 'periodLengthMs'>,
  clockMs: number,
  period: number,
): string {
  return formatMatchMinute(clockMs, period, timingOf(m));
}

/**
 * The line beside the running clock: the half, its added time once the half is over ("Half 1 ·
 * 30+2'"), or "Half time" during the break.
 */
export function clockCaption(m: ClockFields, elapsedMs: number): string {
  if (isHalfTime(m)) return 'Half time';
  const timing = timingOf(m);
  const half = `${getSportConfig(m.sport).periods.periodLabel} ${m.currentPeriod}`;
  const overdue = elapsedMs >= periodStartMs(m.currentPeriod + 1, timing);
  return overdue ? `${half} · ${formatMatchMinute(elapsedMs, m.currentPeriod, timing)}` : half;
}

/**
 * The half length to offer for a new match: what either team played to most recently, since a
 * club's age groups each keep their own; the sport's for teams that haven't played yet.
 */
export function suggestedHalfLengthMs(
  matches: {
    homeTeamId: string;
    awayTeamId: string;
    scheduledAt: string;
    periodLengthMs: number;
  }[],
  teamIds: string[],
  fallbackMs: number,
): number {
  const latest = matches
    .filter((m) => teamIds.includes(m.homeTeamId) || teamIds.includes(m.awayTeamId))
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0];
  return latest?.periodLengthMs ?? fallbackMs;
}
