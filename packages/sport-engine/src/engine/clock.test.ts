import { describe, expect, it } from 'vitest';
import {
  applyClockAction,
  canChangePeriodLength,
  canRecordInteractive,
  ClockTransitionError,
  deriveElapsedMs,
  formatMatchMinute,
  isBreak,
  periodStartMs,
  periodTiming,
  type MatchClockState,
  type PeriodTiming,
} from './clock.js';
import { footballConfig } from '../config/football.js';

const T0 = 1_700_000_000_000;
const MIN = 60_000;

/** Two halves of 45 and nothing after them: periods 1–3 (the 3rd is a tiebreak). */
const TIMING: PeriodTiming = {
  regulationCount: 2,
  periodLengthMs: 45 * MIN,
  extraTimeCount: 0,
  extraTimeLengthMs: 0,
};
/** An under-12 match: two halves of 30, then two of 15 extra time. */
const U12: PeriodTiming = {
  regulationCount: 2,
  periodLengthMs: 30 * MIN,
  extraTimeCount: 2,
  extraTimeLengthMs: 15 * MIN,
};

const scheduled: MatchClockState = {
  status: 'SCHEDULED',
  periodStartedAt: null,
  pausedElapsedMs: 0,
  currentPeriod: 1,
};

describe('periodStartMs', () => {
  it('starts each half where the last one was due to end', () => {
    expect(periodStartMs(1, TIMING)).toBe(0);
    expect(periodStartMs(2, TIMING)).toBe(45 * MIN);
    expect(periodStartMs(2, U12)).toBe(30 * MIN);
  });

  it('runs extra time on from the end of the last half', () => {
    expect(periodStartMs(3, U12)).toBe(60 * MIN);
    expect(periodStartMs(4, U12)).toBe(75 * MIN);
  });
});

describe('periodTiming', () => {
  it('takes the sport’s periods, with the match’s own half length when it has one', () => {
    expect(periodTiming(footballConfig.periods)).toEqual({
      regulationCount: 2,
      periodLengthMs: 45 * MIN,
      extraTimeCount: 2,
      extraTimeLengthMs: 15 * MIN,
    });
    expect(periodTiming(footballConfig.periods, 25 * MIN).periodLengthMs).toBe(25 * MIN);
  });
});

describe('formatMatchMinute', () => {
  it('counts the minute being played, so the first 59 seconds are the 1st minute', () => {
    expect(formatMatchMinute(0, 1, TIMING)).toBe("1'");
    expect(formatMatchMinute(53_000, 1, TIMING)).toBe("1'");
    expect(formatMatchMinute(MIN - 1, 1, TIMING)).toBe("1'");
    expect(formatMatchMinute(MIN, 1, TIMING)).toBe("2'");
    expect(formatMatchMinute(45 * MIN - 1, 1, TIMING)).toBe("45'");
  });

  it('shows time past the end of a half as added time', () => {
    expect(formatMatchMinute(45 * MIN, 1, TIMING)).toBe("45+1'");
    expect(formatMatchMinute(46 * MIN + 30_000, 1, TIMING)).toBe("45+2'");
    expect(formatMatchMinute(92 * MIN + 10_000, 2, TIMING)).toBe("90+3'");
  });

  it('starts the second half on the minute after the first was due to end', () => {
    expect(formatMatchMinute(45 * MIN, 2, TIMING)).toBe("46'");
    expect(formatMatchMinute(90 * MIN - 1, 2, TIMING)).toBe("90'");
  });

  it('follows the match’s own half length', () => {
    expect(formatMatchMinute(29 * MIN, 1, U12)).toBe("30'");
    expect(formatMatchMinute(31 * MIN, 1, U12)).toBe("30+2'");
    expect(formatMatchMinute(30 * MIN, 2, U12)).toBe("31'");
    expect(formatMatchMinute(61 * MIN, 2, U12)).toBe("60+2'");
  });
});

describe('deriveElapsedMs', () => {
  it('returns banked time when the clock is stopped', () => {
    expect(deriveElapsedMs({ periodStartedAt: null, pausedElapsedMs: 90_000 }, T0)).toBe(90_000);
  });

  it('adds wall-clock time since start when running', () => {
    const state = { periodStartedAt: new Date(T0).toISOString(), pausedElapsedMs: 60_000 };
    expect(deriveElapsedMs(state, T0 + 30_000)).toBe(90_000);
  });

  it('never goes negative on clock skew', () => {
    const state = { periodStartedAt: new Date(T0).toISOString(), pausedElapsedMs: 0 };
    expect(deriveElapsedMs(state, T0 - 5_000)).toBe(0);
  });
});

describe('applyClockAction', () => {
  it('KICKOFF starts a scheduled match live with a running clock', () => {
    const next = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
    expect(next).toEqual({
      status: 'LIVE',
      periodStartedAt: new Date(T0).toISOString(),
      pausedElapsedMs: 0,
      currentPeriod: 1,
    });
  });

  it('PAUSE banks elapsed time and stops the clock', () => {
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
    const next = applyClockAction(live, { action: 'PAUSE' }, T0 + 120_000, TIMING);
    expect(next.status).toBe('PAUSED');
    expect(next.periodStartedAt).toBeNull();
    expect(next.pausedElapsedMs).toBe(120_000);
  });

  it('RESUME restarts the clock without losing banked time', () => {
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
    const paused = applyClockAction(live, { action: 'PAUSE' }, T0 + 120_000, TIMING);
    const resumed = applyClockAction(paused, { action: 'RESUME' }, T0 + 300_000, TIMING);
    expect(resumed.status).toBe('LIVE');
    expect(resumed.pausedElapsedMs).toBe(120_000);
    expect(deriveElapsedMs(resumed, T0 + 330_000)).toBe(150_000);
  });

  it('END completes the match and banks the final time', () => {
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
    const done = applyClockAction(live, { action: 'END' }, T0 + 2_700_000, TIMING);
    expect(done.status).toBe('COMPLETED');
    expect(done.periodStartedAt).toBeNull();
    expect(done.pausedElapsedMs).toBe(2_700_000);
  });

  it('END also works from PAUSED', () => {
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
    const paused = applyClockAction(live, { action: 'PAUSE' }, T0 + 100_000, TIMING);
    const done = applyClockAction(paused, { action: 'END' }, T0 + 900_000, TIMING);
    expect(done.status).toBe('COMPLETED');
    expect(done.pausedElapsedMs).toBe(100_000);
  });

  it('ABANDON is allowed from SCHEDULED, LIVE and PAUSED', () => {
    expect(applyClockAction(scheduled, { action: 'ABANDON' }, T0, TIMING).status).toBe('ABANDONED');
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
    expect(applyClockAction(live, { action: 'ABANDON' }, T0 + 1_000, TIMING).status).toBe(
      'ABANDONED',
    );
  });

  it('SET_PERIOD updates the period within bounds and keeps the clock running', () => {
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
    const p2 = applyClockAction(live, { action: 'SET_PERIOD', period: 2 }, T0 + 10, TIMING);
    expect(p2.currentPeriod).toBe(2);
    expect(p2.status).toBe('LIVE');
    expect(p2.periodStartedAt).toBe(live.periodStartedAt);
  });

  it('rejects SET_PERIOD out of range or without a period', () => {
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
    expect(() => applyClockAction(live, { action: 'SET_PERIOD', period: 4 }, T0, TIMING)).toThrow(
      ClockTransitionError,
    );
    expect(() => applyClockAction(live, { action: 'SET_PERIOD' }, T0, TIMING)).toThrow(
      ClockTransitionError,
    );
  });

  it('rejects invalid transitions with a readable message', () => {
    expect(() => applyClockAction(scheduled, { action: 'PAUSE' }, T0, TIMING)).toThrow(
      ClockTransitionError,
    );
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
    const done = applyClockAction(live, { action: 'END' }, T0 + 1, TIMING);
    expect(() => applyClockAction(done, { action: 'RESUME' }, T0 + 2, TIMING)).toThrow(
      /completed/i,
    );
    expect(() => applyClockAction(live, { action: 'KICKOFF' }, T0 + 1, TIMING)).toThrow(
      ClockTransitionError,
    );
  });
});

describe('half time', () => {
  const kickedOff = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);

  it('END_PERIOD stops the clock and sets it to where the next half starts', () => {
    // The first half ran to 47:12, stoppage included.
    const ht = applyClockAction(
      kickedOff,
      { action: 'END_PERIOD' },
      T0 + 47 * MIN + 12_000,
      TIMING,
    );
    expect(ht).toEqual({
      status: 'PAUSED',
      periodStartedAt: null,
      pausedElapsedMs: 45 * MIN,
      currentPeriod: 2,
    });
  });

  it('uses the match’s half length', () => {
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, U12);
    const ht = applyClockAction(live, { action: 'END_PERIOD' }, T0 + 31 * MIN, U12);
    expect(ht.pausedElapsedMs).toBe(30 * MIN);
  });

  it('works from a pause too', () => {
    const paused = applyClockAction(kickedOff, { action: 'PAUSE' }, T0 + 44 * MIN, TIMING);
    const ht = applyClockAction(paused, { action: 'END_PERIOD' }, T0 + 50 * MIN, TIMING);
    expect(ht.currentPeriod).toBe(2);
    expect(ht.pausedElapsedMs).toBe(45 * MIN);
  });

  it('RESUME kicks off the second half from 45:00', () => {
    const ht = applyClockAction(kickedOff, { action: 'END_PERIOD' }, T0 + 46 * MIN, TIMING);
    const second = applyClockAction(ht, { action: 'RESUME' }, T0 + 60 * MIN, TIMING);
    expect(second.status).toBe('LIVE');
    expect(second.currentPeriod).toBe(2);
    expect(deriveElapsedMs(second, T0 + 61 * MIN)).toBe(46 * MIN);
  });

  it('refuses to end the last half: that is full time', () => {
    const ht = applyClockAction(kickedOff, { action: 'END_PERIOD' }, T0 + 45 * MIN, TIMING);
    const second = applyClockAction(ht, { action: 'RESUME' }, T0 + 60 * MIN, TIMING);
    expect(() =>
      applyClockAction(second, { action: 'END_PERIOD' }, T0 + 105 * MIN, TIMING),
    ).toThrow(ClockTransitionError);
  });

  it('refuses a second half time during the break', () => {
    const fourQuarters = { ...TIMING, regulationCount: 4, periodLengthMs: 10 * MIN };
    const live = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, fourQuarters);
    const qt = applyClockAction(live, { action: 'END_PERIOD' }, T0 + 10 * MIN, fourQuarters);
    expect(() =>
      applyClockAction(qt, { action: 'END_PERIOD' }, T0 + 11 * MIN, fourQuarters),
    ).toThrow(/break/i);
  });

  it('refuses it before kick-off and after full time', () => {
    expect(() => applyClockAction(scheduled, { action: 'END_PERIOD' }, T0, TIMING)).toThrow(
      ClockTransitionError,
    );
    const done = applyClockAction(kickedOff, { action: 'END' }, T0 + MIN, TIMING);
    expect(() => applyClockAction(done, { action: 'END_PERIOD' }, T0 + 2 * MIN, TIMING)).toThrow(
      ClockTransitionError,
    );
  });
});

describe('isBreak', () => {
  const kickedOff = applyClockAction(scheduled, { action: 'KICKOFF' }, T0, TIMING);
  const ht = applyClockAction(kickedOff, { action: 'END_PERIOD' }, T0 + 46 * MIN, TIMING);

  it('is true between the halves', () => {
    expect(isBreak(ht, TIMING)).toBe(true);
  });

  it('is false once the second half kicks off, and stays false when it is paused', () => {
    const second = applyClockAction(ht, { action: 'RESUME' }, T0 + 60 * MIN, TIMING);
    expect(isBreak(second, TIMING)).toBe(false);
    const paused = applyClockAction(second, { action: 'PAUSE' }, T0 + 70 * MIN, TIMING);
    expect(isBreak(paused, TIMING)).toBe(false);
  });

  it('is false for a pause in the first half', () => {
    const paused = applyClockAction(kickedOff, { action: 'PAUSE' }, T0 + 20 * MIN, TIMING);
    expect(isBreak(paused, TIMING)).toBe(false);
  });

  it('is false before kick-off and after full time', () => {
    expect(isBreak(scheduled, TIMING)).toBe(false);
    const done = applyClockAction(ht, { action: 'END' }, T0 + 50 * MIN, TIMING);
    expect(isBreak(done, TIMING)).toBe(false);
  });
});

describe('canRecordInteractive', () => {
  it('allows LIVE and PAUSED only', () => {
    expect(canRecordInteractive('LIVE')).toBe(true);
    expect(canRecordInteractive('PAUSED')).toBe(true);
    expect(canRecordInteractive('SCHEDULED')).toBe(false);
    expect(canRecordInteractive('COMPLETED')).toBe(false);
    expect(canRecordInteractive('ABANDONED')).toBe(false);
  });
});

describe('canChangePeriodLength', () => {
  const at = (status: MatchClockState['status'], currentPeriod: number) => ({
    status,
    currentPeriod,
  });

  it('allows a new half length before kick-off and through the first half', () => {
    expect(canChangePeriodLength(at('SCHEDULED', 1))).toBe(true);
    expect(canChangePeriodLength(at('LIVE', 1))).toBe(true);
    expect(canChangePeriodLength(at('PAUSED', 1))).toBe(true);
  });

  it('refuses one from half time on: the second half already starts at the old length', () => {
    expect(canChangePeriodLength(at('PAUSED', 2))).toBe(false);
    expect(canChangePeriodLength(at('LIVE', 2))).toBe(false);
    expect(canChangePeriodLength(at('COMPLETED', 2))).toBe(false);
    expect(canChangePeriodLength(at('ABANDONED', 1))).toBe(false);
  });
});
