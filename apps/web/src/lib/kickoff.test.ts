import { describe, expect, it } from 'vitest';
import { formatKickoff, kickoffFromInputs, kickoffInputs, kickoffParts, matchDay } from './kickoff';

describe('kickoffFromInputs / kickoffInputs', () => {
  it('turns the form’s day and time into a moment, and back again', () => {
    const iso = kickoffFromInputs('2026-12-27', '10:30');
    expect(iso).not.toBeNull();
    expect(kickoffInputs(iso!)).toEqual({ date: '2026-12-27', time: '10:30' });
  });

  it('has no moment until both the day and the time are filled in', () => {
    expect(kickoffFromInputs('', '10:30')).toBeNull();
    expect(kickoffFromInputs('2026-12-27', '')).toBeNull();
    expect(kickoffFromInputs('27/12/2026', '10:30')).toBeNull();
    expect(kickoffFromInputs('2026-13-45', '10:30')).toBeNull();
  });
});

describe('formatKickoff', () => {
  // Tuesday 22 December 2026, 9am in London.
  const now = new Date('2026-12-22T09:00:00Z');
  const london = { now, timeZone: 'Europe/London' };

  it('says the day and the kick-off time', () => {
    expect(formatKickoff('2026-12-27T10:30:00Z', london)).toBe('Sun 27 Dec, 10:30');
  });

  it('says today and tomorrow in words', () => {
    expect(formatKickoff('2026-12-22T18:00:00Z', london)).toBe('Today, 18:00');
    expect(formatKickoff('2026-12-23T10:00:00Z', london)).toBe('Tomorrow, 10:00');
  });

  it('splits into the day and the time, for a label on two short lines', () => {
    expect(kickoffParts('2026-12-27T10:30:00Z', london)).toEqual({
      day: 'Sun 27 Dec',
      time: '10:30',
    });
    expect(kickoffParts('2026-12-23T10:00:00Z', london)).toEqual({
      day: 'Tomorrow',
      time: '10:00',
    });
  });

  it('reads the time where the phone is, not in UTC', () => {
    // 23:30 UTC on Saturday is already half past midnight on Sunday in Lagos.
    expect(formatKickoff('2026-12-26T23:30:00Z', { now, timeZone: 'Africa/Lagos' })).toBe(
      'Sun 27 Dec, 00:30',
    );
  });
});

describe('matchDay', () => {
  // Friday 1 January 2027, 9am in London.
  const london = { now: new Date('2027-01-01T09:00:00Z'), timeZone: 'Europe/London' };

  it('says today and yesterday in words, then the day', () => {
    expect(matchDay('2027-01-01T08:00:00Z', london)).toBe('Today');
    expect(matchDay('2026-12-31T15:00:00Z', london)).toBe('Yesterday');
    expect(
      matchDay('2027-01-01T08:00:00Z', { ...london, now: new Date('2027-01-09T09:00:00Z') }),
    ).toBe('Fri 1 Jan');
  });

  it('adds the year once it isn’t this one', () => {
    expect(matchDay('2026-12-19T10:30:00Z', london)).toBe('Sat 19 Dec 2026');
  });

  it('goes by the day where the phone is', () => {
    // 23:30 UTC on New Year's Eve is already New Year's Day in Lagos.
    expect(matchDay('2026-12-31T23:30:00Z', { ...london, timeZone: 'Africa/Lagos' })).toBe('Today');
  });
});
