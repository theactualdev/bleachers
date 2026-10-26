import { BadRequestException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MatchesService } from '../src/matches/matches.service.js';

const HOME = '11111111-1111-4111-8111-111111111111';
const AWAY = '22222222-2222-4222-8222-222222222222';
const OWN_LEAGUE = '33333333-3333-4333-8333-333333333333';
const FOREIGN_LEAGUE = '44444444-4444-4444-8444-444444444444';
const HOOPS_LEAGUE = '55555555-5555-4555-8555-555555555555';

const competitions: Record<string, { organizationId: string; sport: string }> = {
  [OWN_LEAGUE]: { organizationId: 'org1', sport: 'FOOTBALL' },
  [FOREIGN_LEAGUE]: { organizationId: 'org2', sport: 'FOOTBALL' },
  [HOOPS_LEAGUE]: { organizationId: 'org1', sport: 'BASKETBALL' },
};

function makeMatch(overrides: Record<string, unknown> = {}) {
  const now = new Date();
  return {
    id: '9f883634-7013-4435-b948-ba5f26581c18',
    sport: 'FOOTBALL',
    homeTeamId: HOME,
    awayTeamId: AWAY,
    venue: null,
    scheduledAt: now,
    status: 'SCHEDULED',
    statTier: 'BASIC',
    competitionId: null as string | null,
    createdById: 'u1',
    organizationId: 'org1',
    createdAt: now,
    updatedAt: now,
    periodStartedAt: null,
    pausedElapsedMs: 0,
    currentPeriod: 1,
    ...overrides,
  };
}

/**
 * `competitionId` is a bare nullable FK, so the service is the only thing keeping a
 * match out of another org's table (or another sport's). Prisma is stubbed: these
 * cases are decided before anything is written.
 */
describe('MatchesService competition guard', () => {
  let stored: ReturnType<typeof makeMatch>;
  let service: MatchesService;

  beforeEach(() => {
    stored = makeMatch();
    const prisma = {
      match: {
        findUnique: vi.fn(async () => stored),
        update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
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
      competition: {
        findUnique: vi.fn(
          async ({ where }: { where: { id: string } }) => competitions[where.id] ?? null,
        ),
      },
    };
    const members = { assertMember: vi.fn(async () => undefined) };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    service = new MatchesService(prisma as any, members as any);
  });

  const create = (competitionId: string) =>
    service.create('u1', 'org1', {
      sport: 'FOOTBALL',
      homeTeamId: HOME,
      awayTeamId: AWAY,
      statTier: 'BASIC',
      competitionId,
      startNow: false,
      homeLineup: [],
      awayLineup: [],
    });

  it('create rejects a competition from another org', async () => {
    await expect(create(FOREIGN_LEAGUE)).rejects.toThrow(
      'Competition must belong to the active organization',
    );
  });

  it('create rejects a competition that does not exist', async () => {
    await expect(create('66666666-6666-4666-8666-666666666666')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('create rejects a competition for a different sport', async () => {
    await expect(create(HOOPS_LEAGUE)).rejects.toThrow(
      'Competition must be for the same sport as the match',
    );
  });

  it('update rejects moving a match into another org’s competition', async () => {
    await expect(
      service.update('u1', stored.id, { competitionId: FOREIGN_LEAGUE }),
    ).rejects.toThrow('Competition must belong to the active organization');
    expect(stored.competitionId).toBeNull();
  });

  it('update rejects moving a match into a different sport’s competition', async () => {
    await expect(service.update('u1', stored.id, { competitionId: HOOPS_LEAGUE })).rejects.toThrow(
      'Competition must be for the same sport as the match',
    );
    expect(stored.competitionId).toBeNull();
  });

  it('update files a match under its own org’s competition', async () => {
    const m = await service.update('u1', stored.id, { competitionId: OWN_LEAGUE });
    expect(m.competitionId).toBe(OWN_LEAGUE);
  });

  it('update clears the competition with null', async () => {
    stored = makeMatch({ competitionId: OWN_LEAGUE });
    const m = await service.update('u1', stored.id, { competitionId: null });
    expect(m.competitionId).toBeNull();
  });
});
