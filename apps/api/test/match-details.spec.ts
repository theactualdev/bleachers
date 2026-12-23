import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MatchesService } from '../src/matches/matches.service.js';

const HOME = '11111111-1111-4111-8111-111111111111';
const AWAY = '22222222-2222-4222-8222-222222222222';
const HALF_45 = 45 * 60_000;
const HALF_30 = 30 * 60_000;

function makeMatch(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  return {
    id: '9f883634-7013-4435-b948-ba5f26581c18',
    sport: 'FOOTBALL',
    homeTeamId: HOME,
    awayTeamId: AWAY,
    venue: null as string | null,
    scheduledAt: now,
    status: 'SCHEDULED',
    statTier: 'BASIC',
    competitionId: null as string | null,
    createdById: 'u1',
    organizationId: 'org1',
    createdAt: now,
    updatedAt: now,
    periodStartedAt: null as Date | null,
    pausedElapsedMs: 0,
    currentPeriod: 1,
    periodLengthMs: HALF_45,
    ...overrides,
  };
}

function team(id: string) {
  const now = new Date();
  return {
    id,
    name: 'Team',
    sport: 'FOOTBALL',
    colors: { primary: '#1E90FF' },
    logo: null,
    organizationId: 'org1',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * A match's details after it was made: when it kicks off, where, and how long its halves last.
 * Prisma is stubbed: what's checked is what the service writes, or refuses to.
 */
describe('MatchesService match details', () => {
  let stored: ReturnType<typeof makeMatch>;
  let service: MatchesService;

  beforeEach(() => {
    stored = makeMatch();
    const prisma = {
      match: {
        // Creating a match reads it back with its teams; a plain read gets the bare row.
        findUnique: vi.fn(async (args: { include?: unknown }) =>
          args.include
            ? { ...stored, homeTeam: team(HOME), awayTeam: team(AWAY), lineups: [] }
            : stored,
        ),
        update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          stored = { ...stored, ...data };
          return stored;
        }),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          stored = { ...stored, ...data };
          return stored;
        }),
      },
      team: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          organizationId: 'org1',
          sport: 'FOOTBALL',
        })),
      },
      player: { count: vi.fn(async () => 0) },
      matchLineup: { createMany: vi.fn(async () => ({ count: 0 })) },
      $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
    };
    const members = { assertMember: vi.fn(async () => undefined) };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    service = new MatchesService(prisma as any, members as any);
  });

  const update = (input: Record<string, unknown>) =>
    service.update('u1', stored.id, input as Parameters<MatchesService['update']>[2]);

  it('moves the kick-off and sets the venue', async () => {
    const saved = await update({
      scheduledAt: '2026-12-27T10:30:00.000Z',
      venue: 'Hackney Marshes, pitch 3',
    });
    expect(saved.scheduledAt).toBe('2026-12-27T10:30:00.000Z');
    expect(saved.venue).toBe('Hackney Marshes, pitch 3');
  });

  it('clears the venue when it is sent blank, rather than keeping an empty name', async () => {
    stored = makeMatch({ venue: 'Old ground' });
    expect((await update({ venue: '   ' })).venue).toBeNull();
    stored = makeMatch({ venue: 'Old ground' });
    expect((await update({ venue: null })).venue).toBeNull();
  });

  it('trims the venue a new match is made with, and keeps a blank one empty', async () => {
    const make = (venue: string) =>
      service.create('u1', 'org1', {
        sport: 'FOOTBALL',
        homeTeamId: HOME,
        awayTeamId: AWAY,
        venue,
        statTier: 'BASIC',
        startNow: false,
        homeLineup: [],
        awayLineup: [],
      });
    await make('  The Rec  ');
    expect(stored.venue).toBe('The Rec');
    await make('  ');
    expect(stored.venue).toBeNull();
  });

  it('changes the half length before kick-off', async () => {
    expect((await update({ periodLengthMs: HALF_30 })).periodLengthMs).toBe(HALF_30);
  });

  it('changes the half length during the first half, when the scorer notices it was wrong', async () => {
    stored = makeMatch({ status: 'LIVE', periodStartedAt: new Date(), currentPeriod: 1 });
    expect((await update({ periodLengthMs: HALF_30 })).periodLengthMs).toBe(HALF_30);
    stored = makeMatch({ status: 'PAUSED', pausedElapsedMs: 10 * 60_000, currentPeriod: 1 });
    expect((await update({ periodLengthMs: HALF_30 })).periodLengthMs).toBe(HALF_30);
  });

  it('refuses a new half length once the first half is over: the clock has already moved on', async () => {
    // At half time the clock stands at the old half length, which the second half counts on.
    const atBreak = makeMatch({ status: 'PAUSED', pausedElapsedMs: HALF_45, currentPeriod: 2 });
    const secondHalf = makeMatch({
      status: 'LIVE',
      periodStartedAt: new Date(),
      pausedElapsedMs: HALF_45,
      currentPeriod: 2,
    });
    const finished = makeMatch({
      status: 'COMPLETED',
      pausedElapsedMs: 95 * 60_000,
      currentPeriod: 2,
    });
    for (const m of [atBreak, secondHalf, finished]) {
      stored = m;
      await expect(update({ periodLengthMs: HALF_30 })).rejects.toThrow(BadRequestException);
      expect(stored.periodLengthMs).toBe(HALF_45);
    }
  });

  it('lets a finished match keep its half length when the form sends it back unchanged', async () => {
    stored = makeMatch({ status: 'COMPLETED', pausedElapsedMs: 95 * 60_000, currentPeriod: 2 });
    const saved = await update({ periodLengthMs: HALF_45, venue: 'The Rec' });
    expect(saved.venue).toBe('The Rec');
  });
});
