import { describe, expect, it } from 'vitest';
import {
  clockCaption,
  type ClockFields,
  isHalfTime,
  isInPlay,
  minuteOf,
  type QueuedClockAction,
  suggestedHalfLengthMs,
  withQueuedClock,
} from './match-clock';

const T0 = Date.parse('2026-12-20T10:00:00.000Z');
const MIN = 60_000;

/** An under-12 match, kicked off at T0, with 30-minute halves. */
const live: ClockFields = {
  sport: 'FOOTBALL',
  status: 'LIVE',
  periodStartedAt: new Date(T0).toISOString(),
  pausedElapsedMs: 0,
  currentPeriod: 1,
  periodLengthMs: 30 * MIN,
};

const queued = (action: QueuedClockAction['action'], tappedAt: number): QueuedClockAction => ({
  id: `${action}-${tappedAt}`,
  matchId: 'm1',
  action,
  tappedAt,
});

describe('withQueuedClock', () => {
  it('is the server’s copy when nothing is queued', () => {
    expect(withQueuedClock(live, [])).toEqual(live);
  });

  it('applies a change made with no signal at the moment it was tapped', () => {
    const m = withQueuedClock(live, [queued('PAUSE', T0 + 12 * MIN)]);
    expect(m.status).toBe('PAUSED');
    expect(m.pausedElapsedMs).toBe(12 * MIN);
  });

  it('applies queued changes in the order they were tapped', () => {
    const m = withQueuedClock(live, [
      queued('RESUME', T0 + 20 * MIN),
      queued('PAUSE', T0 + 12 * MIN),
    ]);
    expect(m.status).toBe('LIVE');
    expect(m.periodStartedAt).toBe(new Date(T0 + 20 * MIN).toISOString());
  });

  it('passes over a change the server already has', () => {
    const paused = {
      ...live,
      status: 'PAUSED' as const,
      periodStartedAt: null,
      pausedElapsedMs: 5 * MIN,
    };
    expect(withQueuedClock(paused, [queued('PAUSE', T0 + 5 * MIN)])).toEqual(paused);
  });

  it('keeps the rest of the match as it is', () => {
    const detail = { ...live, id: 'm1', homeTeam: { name: 'Harbour U12' } };
    expect(withQueuedClock(detail, [queued('PAUSE', T0 + MIN)])).toMatchObject({
      id: 'm1',
      homeTeam: { name: 'Harbour U12' },
    });
  });
});

describe('isHalfTime', () => {
  it('is true once the first half has been ended and until the second kicks off', () => {
    const ht = withQueuedClock(live, [queued('END_PERIOD', T0 + 31 * MIN)]);
    expect(isHalfTime(ht)).toBe(true);
    expect(isHalfTime(withQueuedClock(ht, [queued('RESUME', T0 + 40 * MIN)]))).toBe(false);
  });

  it('is false for an ordinary pause', () => {
    expect(isHalfTime(withQueuedClock(live, [queued('PAUSE', T0 + 10 * MIN)]))).toBe(false);
  });
});

describe('minuteOf', () => {
  it('reads a moment by the match’s own half length', () => {
    expect(minuteOf(live, 31 * MIN, 1)).toBe("30+2'");
    expect(minuteOf(live, 30 * MIN, 2)).toBe("31'");
  });
});

describe('clockCaption', () => {
  it('names the half', () => {
    expect(clockCaption(live, 10 * MIN)).toBe('Half 1');
  });

  it('adds the minute once the half has gone into added time', () => {
    expect(clockCaption(live, 31 * MIN)).toBe("Half 1 · 30+2'");
  });

  it('says half time during the break', () => {
    const ht = withQueuedClock(live, [queued('END_PERIOD', T0 + 31 * MIN)]);
    expect(clockCaption(ht, ht.pausedElapsedMs)).toBe('Half time');
  });
});

describe('suggestedHalfLengthMs', () => {
  const played = (homeTeamId: string, awayTeamId: string, day: number, minutes: number) => ({
    homeTeamId,
    awayTeamId,
    scheduledAt: new Date(T0 + day * 86_400_000).toISOString(),
    periodLengthMs: minutes * MIN,
  });

  it('offers what either team played to most recently', () => {
    const matches = [
      played('u12', 'x', 1, 25),
      played('y', 'u12', 3, 30),
      played('u14', 'z', 5, 35),
    ];
    expect(suggestedHalfLengthMs(matches, ['u12', 'rival'], 45 * MIN)).toBe(30 * MIN);
  });

  it('falls back to the sport’s half length for teams that haven’t played', () => {
    expect(suggestedHalfLengthMs([played('u14', 'z', 5, 35)], ['u12'], 45 * MIN)).toBe(45 * MIN);
  });
});

describe('isInPlay', () => {
  it('is true only while the match is live or paused', () => {
    expect(isInPlay('LIVE')).toBe(true);
    expect(isInPlay('PAUSED')).toBe(true);
    expect(isInPlay('SCHEDULED')).toBe(false);
    expect(isInPlay('COMPLETED')).toBe(false);
    expect(isInPlay('ABANDONED')).toBe(false);
  });
});
