import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CreateMatchSchema } from '@bleachers/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { MatchesService } from '../src/matches/matches.service';
import { MembershipService } from '../src/orgs/membership.service';
import { connectWithRetry, createTestUser, deleteTestUser, getPersonalOrg } from './helpers/auth';

/**
 * Deleting a match against a real Postgres, where the lineups and events have to go with it, and
 * asking for the same match twice, as a phone does when the first answer never reached it.
 */
describe('Deleting a match, and never making it twice (integration)', () => {
  const prisma = new PrismaService();
  const matches = new MatchesService(prisma, new MembershipService(prisma));

  let ownerId = '';
  let scorerId = '';
  let strangerId = '';
  let orgId = '';
  let strangerOrgId = '';
  let playerId = '';
  const team = { home: randomUUID(), away: randomUUID() };
  const strangers = { home: randomUUID(), away: randomUUID() };

  const input = (over: Record<string, unknown> = {}) =>
    CreateMatchSchema.parse({
      sport: 'FOOTBALL',
      homeTeamId: team.home,
      awayTeamId: team.away,
      startNow: true,
      homeLineup: [{ playerId, isStarter: true }],
      ...over,
    });

  beforeAll(async () => {
    await connectWithRetry(prisma);
    [ownerId, scorerId, strangerId] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ]);
    [orgId, strangerOrgId] = [await getPersonalOrg(ownerId), await getPersonalOrg(strangerId)];
    await prisma.orgMembership.create({ data: { orgId, userId: scorerId, role: 'SCORER' } });
    const row = (id: string, name: string, organizationId: string, createdById: string) => ({
      id,
      name,
      organizationId,
      createdById,
      sport: 'FOOTBALL' as const,
      colors: { primary: '#101010' },
    });
    await prisma.team.createMany({
      data: [
        row(team.home, 'Delete Home', orgId, ownerId),
        row(team.away, 'Delete Away', orgId, ownerId),
        row(strangers.home, 'Other Home', strangerOrgId, strangerId),
        row(strangers.away, 'Other Away', strangerOrgId, strangerId),
      ],
    });
    const player = await prisma.player.create({
      data: { name: 'Delete Player', organizationId: orgId, createdById: ownerId },
    });
    playerId = player.id;
  }, 120_000);

  afterAll(async () => {
    const orgs = [orgId, strangerOrgId].filter(Boolean);
    await prisma.match.deleteMany({ where: { organizationId: { in: orgs } } });
    await prisma.team.deleteMany({ where: { organizationId: { in: orgs } } });
    await prisma.player.deleteMany({ where: { organizationId: { in: orgs } } });
    await prisma.$disconnect();
    await Promise.all([ownerId, scorerId, strangerId].map(deleteTestUser));
  }, 120_000);

  it('takes the match, its lineups and its events when an owner deletes it', async () => {
    const { id } = await matches.create(ownerId, orgId, input());
    const event = (over: object) => ({
      id: randomUUID(),
      matchId: id,
      type: 'goal',
      side: 'HOME' as const,
      playerId,
      period: 1,
      recordedById: scorerId,
      ...over,
    });
    const wrong = event({ voided: true, voidedById: ownerId, voidedAt: new Date() });
    await prisma.event.create({ data: wrong });
    // Points at the one it corrected, so the two have to be able to go together.
    await prisma.event.create({ data: event({ replacesEventId: wrong.id }) });

    await matches.delete(ownerId, id);

    expect(await prisma.match.count({ where: { id } })).toBe(0);
    expect(await prisma.matchLineup.count({ where: { matchId: id } })).toBe(0);
    expect(await prisma.event.count({ where: { matchId: id } })).toBe(0);
    // The player stays, and so do the teams.
    expect(await prisma.player.count({ where: { id: playerId } })).toBe(1);
    await expect(matches.delete(ownerId, id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a scorer of the club, and anyone from another', async () => {
    const { id } = await matches.create(scorerId, orgId, input());
    await expect(matches.delete(scorerId, id)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(matches.delete(strangerId, id)).rejects.toBeInstanceOf(ForbiddenException);
    expect(await prisma.match.count({ where: { id } })).toBe(1);
  });

  it('gives back the match it already made when asked for it again', async () => {
    const id = randomUUID();
    const first = await matches.create(ownerId, orgId, input({ id }));
    const again = await matches.create(ownerId, orgId, input({ id }));
    expect(first.id).toBe(id);
    expect(again.id).toBe(id);
    expect(again.periodStartedAt).toBe(first.periodStartedAt);
    expect(again.lineups).toHaveLength(1);
  });

  it('makes one match when both requests arrive together', async () => {
    const id = randomUUID();
    const both = await Promise.all([
      matches.create(ownerId, orgId, input({ id })),
      matches.create(ownerId, orgId, input({ id })),
    ]);
    expect(both.map((m) => m.id)).toEqual([id, id]);
    expect(await prisma.matchLineup.count({ where: { matchId: id } })).toBe(1);
  });

  it('never hands over another club’s match', async () => {
    const id = randomUUID();
    await matches.create(ownerId, orgId, input({ id }));
    await expect(
      matches.create(
        strangerId,
        strangerOrgId,
        input({
          id,
          homeTeamId: strangers.home,
          awayTeamId: strangers.away,
          homeLineup: [],
        }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
