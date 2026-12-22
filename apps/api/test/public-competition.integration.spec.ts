import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { MembershipService } from '../src/orgs/membership.service';
import { OrgsService } from '../src/orgs/orgs.service';
import { CompetitionsService } from '../src/competitions/competitions.service';
import { SharingService } from '../src/sharing/sharing.service';
import { StatisticsService } from '../src/statistics/statistics.service';
import { connectWithRetry, createTestUser, deleteTestUser } from './helpers/auth';

/**
 * A competition's public page: the table, top scorers and matches, for parents who have the link
 * and no account. The club's page and each match's page point to it.
 */
describe('Public competition (integration)', () => {
  const prisma = new PrismaService();
  const members = new MembershipService(prisma);
  const orgs = new OrgsService(prisma, members);
  const competitions = new CompetitionsService(prisma, members);
  const sharing = new SharingService(prisma, new StatisticsService(prisma, members));

  let ownerId = '';
  let orgId = '';
  let competitionId = '';
  let playedId = '';
  let upcomingId = '';
  let otherId = '';

  beforeAll(async () => {
    await connectWithRetry(prisma);
    ownerId = await createTestUser();
    orgId = (await orgs.create(ownerId, { name: 'Harbour Juniors' })).id;
    const team = (name: string) =>
      prisma.team.create({
        data: {
          name,
          colors: { primary: '#1E90FF' },
          sport: 'FOOTBALL',
          organizationId: orgId,
          createdById: ownerId,
        },
      });
    const home = await team('Harbour U12');
    const away = await team('Union U12');
    const ada = await prisma.player.create({
      data: { name: 'Ada', organizationId: orgId, createdById: ownerId },
    });
    competitionId = (
      await competitions.create(ownerId, orgId, {
        name: 'Under-12 League',
        sport: 'FOOTBALL',
        format: 'ROUND_ROBIN',
      })
    ).id;
    const match = (status: 'COMPLETED' | 'SCHEDULED', competition: string | null) =>
      prisma.match.create({
        data: {
          sport: 'FOOTBALL',
          homeTeamId: home.id,
          awayTeamId: away.id,
          scheduledAt: new Date(),
          status,
          competitionId: competition,
          organizationId: orgId,
          createdById: ownerId,
        },
      });
    playedId = (await match('COMPLETED', competitionId)).id;
    upcomingId = (await match('SCHEDULED', competitionId)).id;
    otherId = (await match('COMPLETED', null)).id;
    const goal = (side: 'HOME' | 'AWAY', playerId: string | null, voided = false) => ({
      id: randomUUID(),
      matchId: playedId,
      type: 'goal',
      side,
      playerId,
      period: 1,
      recordedById: ownerId,
      voided,
    });
    await prisma.event.createMany({
      data: [
        goal('HOME', ada.id),
        goal('HOME', ada.id),
        goal('AWAY', null),
        goal('AWAY', null, true),
      ],
    });
  });

  afterAll(async () => {
    if (orgId) {
      await prisma.match.deleteMany({ where: { organizationId: orgId } });
      await prisma.competition.deleteMany({ where: { organizationId: orgId } });
      await prisma.player.deleteMany({ where: { organizationId: orgId } });
      await prisma.team.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    await prisma.$disconnect();
    await deleteTestUser(ownerId);
  });

  it('serves the table, top scorers and matches to anyone with the link', async () => {
    const view = await competitions.publicView(competitionId);

    expect(view.competition).toMatchObject({ name: 'Under-12 League', format: 'ROUND_ROBIN' });
    expect(view.standings.map((r) => [r.teamName, r.points])).toEqual([
      ['Harbour U12', 3],
      ['Union U12', 0],
    ]);
    expect(view.topScorers).toEqual([expect.objectContaining({ playerName: 'Ada', goals: 2 })]);

    const ids = view.matches.map((m) => m.id);
    expect(ids).toEqual(expect.arrayContaining([playedId, upcomingId]));
    expect(ids).not.toContain(otherId);
    expect(view.matches.find((m) => m.id === playedId)).toMatchObject({
      homeScore: 2,
      awayScore: 1,
      homeTeam: { name: 'Harbour U12' },
    });
  });

  it('names the club, and links to its page only once that page is public', async () => {
    expect((await competitions.publicView(competitionId)).club).toEqual({
      name: 'Harbour Juniors',
      slug: null,
    });
    await orgs.update(ownerId, orgId, { isPublic: true });
    const { slug } = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    expect((await competitions.publicView(competitionId)).club).toEqual({
      name: 'Harbour Juniors',
      slug,
    });
  });

  it("404s for a competition that doesn't exist", async () => {
    await expect(competitions.publicView(randomUUID())).rejects.toThrow(NotFoundException);
  });

  it('lists the competitions on the public club page', async () => {
    await orgs.update(ownerId, orgId, { isPublic: true });
    const { slug } = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const profile = await orgs.publicProfile(slug);
    expect(profile.competitions).toEqual([
      { id: competitionId, name: 'Under-12 League', format: 'ROUND_ROBIN' },
    ]);
  });

  it("names a public match's competition, so its page can link to the table", async () => {
    expect((await sharing.publicMatch(playedId)).competition).toEqual({
      id: competitionId,
      name: 'Under-12 League',
    });
    expect((await sharing.publicMatch(otherId)).competition).toBeNull();
  });

  it('gives the public pages each match’s half length and clock, so they can tell half time', async () => {
    await prisma.match.update({
      where: { id: upcomingId },
      data: {
        status: 'PAUSED',
        currentPeriod: 2,
        pausedElapsedMs: 30 * 60_000,
        periodLengthMs: 30 * 60_000,
      },
    });
    expect((await sharing.publicMatch(upcomingId)).match).toMatchObject({
      periodLengthMs: 30 * 60_000,
    });
    expect(
      (await competitions.publicView(competitionId)).matches.find((m) => m.id === upcomingId),
    ).toMatchObject({
      status: 'PAUSED',
      periodStartedAt: null,
      pausedElapsedMs: 30 * 60_000,
      currentPeriod: 2,
      periodLengthMs: 30 * 60_000,
    });
  });
});
