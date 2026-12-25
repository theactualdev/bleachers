import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { MembershipService } from '../src/orgs/membership.service';
import { OrgsService } from '../src/orgs/orgs.service';
import { CompetitionsService } from '../src/competitions/competitions.service';
import { MatchesService } from '../src/matches/matches.service';
import { SharingService } from '../src/sharing/sharing.service';
import { StatisticsService } from '../src/statistics/statistics.service';
import { TeamsService } from '../src/teams/teams.service';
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
  const matches = new MatchesService(prisma, members);
  const teams = new TeamsService(prisma, members);

  let ownerId = '';
  let orgId = '';
  let homeId = '';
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
    homeId = home.id;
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

  it('sends each match in a list with its score, leaving voided goals out', async () => {
    const all = await matches.list(ownerId, orgId);
    expect(all.find((m) => m.id === playedId)?.score).toEqual([2, 1]);
    expect(all.find((m) => m.id === otherId)?.score).toEqual([0, 0]);
    const ofTeam = await matches.list(ownerId, orgId, homeId);
    expect(ofTeam.find((m) => m.id === playedId)?.score).toEqual([2, 1]);
  });

  it('gives a team its own public page: its record, results and fixtures, and no squad', async () => {
    await orgs.update(ownerId, orgId, { isPublic: true });
    const { slug } = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const view = await teams.publicView(homeId);

    expect(view.team).toEqual({
      id: homeId,
      name: 'Harbour U12',
      colors: { primary: '#1E90FF' },
      logo: null,
    });
    expect(view.club).toEqual({ name: 'Harbour Juniors', slug });
    // Two played: 2–1 in the league, and 0–0 outside it.
    expect(view.record).toMatchObject({ played: 2, won: 1, drawn: 1, lost: 0, goalsFor: 2 });
    expect(view.recentMatches.find((m) => m.id === playedId)).toMatchObject({
      homeScore: 2,
      awayScore: 1,
    });
    expect(view.upcomingMatches.map((m) => m.id)).toEqual([upcomingId]);
    // The scorer's name is on the match's page; the team's has nobody's.
    expect(JSON.stringify(view)).not.toContain('Ada');
  });

  it('keeps a team’s page private while the club’s is', async () => {
    await orgs.update(ownerId, orgId, { isPublic: false });
    await expect(teams.publicView(homeId)).rejects.toThrow(NotFoundException);
    await expect(teams.publicView(randomUUID())).rejects.toThrow(NotFoundException);
    await orgs.update(ownerId, orgId, { isPublic: true });
  });

  it('gives the public club page only what it shows, not who created what', async () => {
    const { slug } = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    expect(JSON.stringify(await orgs.publicProfile(slug))).not.toContain(ownerId);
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
