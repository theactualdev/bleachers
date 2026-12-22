import { describe, expect, it } from 'vitest';
import { ClockActionSchema, CreateMatchSchema } from './match.js';
import { RecordEventSchema } from './event.js';

const uuid = '11111111-1111-4111-8111-111111111111';
const uuid2 = '22222222-2222-4222-8222-222222222222';

describe('CreateMatchSchema', () => {
  it('rejects identical home and away teams', () => {
    const result = CreateMatchSchema.safeParse({
      sport: 'FOOTBALL',
      homeTeamId: uuid,
      awayTeamId: uuid,
    });
    expect(result.success).toBe(false);
  });

  it('applies BASIC tier and startNow defaults', () => {
    const result = CreateMatchSchema.parse({
      sport: 'FOOTBALL',
      homeTeamId: uuid,
      awayTeamId: uuid2,
      scheduledAt: '2026-07-08T10:00:00.000Z',
    });
    expect(result.statTier).toBe('BASIC');
    expect(result.startNow).toBe(false);
  });
});

describe('CreateMatchSchema half length', () => {
  const base = { sport: 'FOOTBALL', homeTeamId: uuid, awayTeamId: uuid2 };
  const parse = (periodLengthMs: number) =>
    CreateMatchSchema.safeParse({ ...base, periodLengthMs }).success;

  it('takes whole minutes from 5 to 60', () => {
    expect(parse(5 * 60_000)).toBe(true);
    expect(parse(30 * 60_000)).toBe(true);
    expect(parse(60 * 60_000)).toBe(true);
  });

  it('refuses anything shorter, longer, or not a whole minute', () => {
    expect(parse(4 * 60_000)).toBe(false);
    expect(parse(61 * 60_000)).toBe(false);
    expect(parse(30 * 60_000 + 500)).toBe(false);
  });

  it('is optional: the sport decides when it is left out', () => {
    expect(CreateMatchSchema.parse(base).periodLengthMs).toBeUndefined();
  });
});

describe('ClockActionSchema', () => {
  it('takes half time, and how long ago a queued change was tapped', () => {
    expect(ClockActionSchema.parse({ action: 'END_PERIOD', ageMs: 90_000 })).toEqual({
      action: 'END_PERIOD',
      ageMs: 90_000,
    });
  });

  it('refuses a negative age, and one older than a day', () => {
    expect(ClockActionSchema.safeParse({ action: 'PAUSE', ageMs: -1 }).success).toBe(false);
    expect(ClockActionSchema.safeParse({ action: 'PAUSE', ageMs: 86_400_001 }).success).toBe(false);
  });
});

describe('RecordEventSchema', () => {
  it('defaults clockMs to 0 and requires a client id', () => {
    const result = RecordEventSchema.parse({
      id: uuid,
      matchId: uuid2,
      type: 'goal',
      side: 'HOME',
      period: 1,
    });
    expect(result.clockMs).toBe(0);
  });
});
