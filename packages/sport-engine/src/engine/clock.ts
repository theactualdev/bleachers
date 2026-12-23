/**
 * Match lifecycle + clock as pure state transitions.
 *
 * The clock is never a counter — it is derived from wall-clock timestamps, so
 * a page reload, a locked phone, or a throttled background tab cannot lose or
 * drift time. `pausedElapsedMs` banks time while stopped; `periodStartedAt`
 * marks when the clock last started running (null = stopped). The clock is
 * cumulative across periods, and each period after the first starts where the
 * one before was due to end (45:00 for the second half), whatever stoppage was
 * played: football's convention.
 */

import type { PeriodConfig } from '../config/schema.js';

export type MatchLifecycleStatus = 'SCHEDULED' | 'LIVE' | 'PAUSED' | 'COMPLETED' | 'ABANDONED';

/** How long a match's periods last. The half length is the match's own; the rest is the sport's. */
export interface PeriodTiming {
  regulationCount: number;
  periodLengthMs: number;
  extraTimeCount: number;
  extraTimeLengthMs: number;
}

const MINUTE_MS = 60_000;

/** The sport's periods, with the match's own half length when it has one (youth halves are shorter). */
export function periodTiming(periods: PeriodConfig, periodLengthMs?: number): PeriodTiming {
  return {
    regulationCount: periods.regulationCount,
    periodLengthMs: periodLengthMs ?? periods.periodLengthMs,
    extraTimeCount: periods.extraTimeCount,
    extraTimeLengthMs: periods.extraTimeLengthMs,
  };
}

/** The highest period a match can reach: regulation, extra time, then one for a tiebreak. */
export function maxPeriod(t: PeriodTiming): number {
  return t.regulationCount + t.extraTimeCount + 1;
}

/** Where `period` starts on the cumulative clock: 0, then each period's due end, extra time last. */
export function periodStartMs(period: number, t: PeriodTiming): number {
  const before = Math.max(0, period - 1);
  const regulation = Math.min(before, t.regulationCount);
  const extra = Math.max(0, before - t.regulationCount);
  return regulation * t.periodLengthMs + extra * t.extraTimeLengthMs;
}

/**
 * A moment as football writes it: the minute being played, so 0:53 is the 1st minute (1'), and
 * time past the end of a period counts as added time on its last minute (45+2').
 */
export function formatMatchMinute(clockMs: number, period: number, t: PeriodTiming): string {
  const minute = Math.floor(Math.max(0, clockMs) / MINUTE_MS) + 1;
  const endMinute = Math.round(periodStartMs(period + 1, t) / MINUTE_MS);
  return minute > endMinute ? `${endMinute}+${minute - endMinute}'` : `${minute}'`;
}

/**
 * The break before a period: stopped, in a period after the first, with none of it played yet.
 * Half time is the break before the second half.
 */
export function isBreak(state: MatchClockState, t: PeriodTiming): boolean {
  return (
    state.status === 'PAUSED' &&
    state.currentPeriod > 1 &&
    state.periodStartedAt === null &&
    state.pausedElapsedMs === periodStartMs(state.currentPeriod, t)
  );
}

export interface MatchClockState {
  status: MatchLifecycleStatus;
  periodStartedAt: string | null;
  pausedElapsedMs: number;
  currentPeriod: number;
}

export type ClockActionInput = {
  /**
   * END_PERIOD ends a period before the last (half time): the clock stops at the next period's
   * start, and RESUME kicks that period off.
   */
  action: 'KICKOFF' | 'PAUSE' | 'RESUME' | 'END_PERIOD' | 'END' | 'ABANDON' | 'SET_PERIOD';
  period?: number;
};

/**
 * Whether a match's half length can still change: before kick-off and through the first half.
 * From half time on, the clock already stands at the old length, which the second half counts on.
 */
export function canChangePeriodLength(state: Pick<MatchClockState, 'status' | 'currentPeriod'>) {
  if (state.status === 'SCHEDULED') return true;
  return (state.status === 'LIVE' || state.status === 'PAUSED') && state.currentPeriod === 1;
}

export class ClockTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClockTransitionError';
  }
}

export function deriveElapsedMs(
  state: Pick<MatchClockState, 'periodStartedAt' | 'pausedElapsedMs'>,
  nowMs: number,
): number {
  if (!state.periodStartedAt) return state.pausedElapsedMs;
  const running = nowMs - Date.parse(state.periodStartedAt);
  return state.pausedElapsedMs + Math.max(0, running);
}

/** Bank whatever is on the clock and stop it. */
function stopped(
  state: MatchClockState,
  nowMs: number,
): Pick<MatchClockState, 'periodStartedAt' | 'pausedElapsedMs'> {
  return { periodStartedAt: null, pausedElapsedMs: deriveElapsedMs(state, nowMs) };
}

export function applyClockAction(
  state: MatchClockState,
  input: ClockActionInput,
  nowMs: number,
  timing: PeriodTiming,
): MatchClockState {
  const fail = (msg: string): never => {
    throw new ClockTransitionError(msg);
  };

  switch (input.action) {
    case 'KICKOFF':
      if (state.status !== 'SCHEDULED')
        fail(`Cannot kick off a ${state.status.toLowerCase()} match`);
      return {
        status: 'LIVE',
        periodStartedAt: new Date(nowMs).toISOString(),
        pausedElapsedMs: 0,
        currentPeriod: 1,
      };

    case 'PAUSE':
      if (state.status !== 'LIVE') fail(`Cannot pause a ${state.status.toLowerCase()} match`);
      return { ...state, status: 'PAUSED', ...stopped(state, nowMs) };

    case 'RESUME':
      if (state.status !== 'PAUSED') fail(`Cannot resume a ${state.status.toLowerCase()} match`);
      return { ...state, status: 'LIVE', periodStartedAt: new Date(nowMs).toISOString() };

    case 'END_PERIOD': {
      if (state.status !== 'LIVE' && state.status !== 'PAUSED')
        fail(`Cannot end a period of a ${state.status.toLowerCase()} match`);
      if (isBreak(state, timing)) fail('The break has already started');
      if (state.currentPeriod >= timing.regulationCount)
        fail('This is the last period: end the match instead');
      const next = state.currentPeriod + 1;
      return {
        status: 'PAUSED',
        periodStartedAt: null,
        pausedElapsedMs: periodStartMs(next, timing),
        currentPeriod: next,
      };
    }

    case 'END':
      if (state.status !== 'LIVE' && state.status !== 'PAUSED')
        fail(`Cannot end a ${state.status.toLowerCase()} match`);
      return { ...state, status: 'COMPLETED', ...stopped(state, nowMs) };

    case 'ABANDON':
      if (state.status === 'COMPLETED' || state.status === 'ABANDONED')
        fail(`Cannot abandon a ${state.status.toLowerCase()} match`);
      return { ...state, status: 'ABANDONED', ...stopped(state, nowMs) };

    case 'SET_PERIOD': {
      if (state.status !== 'LIVE' && state.status !== 'PAUSED')
        fail(`Cannot change period of a ${state.status.toLowerCase()} match`);
      const p = input.period;
      const last = maxPeriod(timing);
      if (p === undefined || !Number.isInteger(p) || p < 1 || p > last)
        fail(`Period must be between 1 and ${last}`);
      return { ...state, currentPeriod: p as number };
    }
  }
}

/** Interactive recording (live screen taps + undo) is only valid mid-match. */
export function canRecordInteractive(status: MatchLifecycleStatus): boolean {
  return status === 'LIVE' || status === 'PAUSED';
}
