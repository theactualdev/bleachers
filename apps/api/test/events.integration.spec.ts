import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service';
import { EventsService } from '../src/events/events.service';
import { StatisticsService } from '../src/statistics/statistics.service';
import { MatchesService } from '../src/matches/matches.service';
import { MembershipService } from '../src/orgs/membership.service';
import type { RealtimeGateway } from '../src/realtime/realtime.gateway';
import { connectWithRetry, createTestUser, deleteTestUser, getPersonalOrg } from './helpers/auth';

/**
 * Integration test against a real Postgres (uses DATABASE_URL). Exercises the event-sourcing
 * write path and derived-statistics read path end to end, including idempotency and voiding.
 * Services are instantiated directly (no HTTP/auth) so the test targets domain logic.
 */
describe('Events + Statistics (integration)', () => {
  const prisma = new PrismaService();
  // RealtimeGateway is a broadcast side-effect; a no-op double keeps the test hermetic.
  const realtime = {
    broadcastEvent: () => {},
    broadcastVoid: () => {},
  } as unknown as RealtimeGateway;
  const members = new MembershipService(prisma);
  const events = new EventsService(prisma, realtime, members);
  const stats = new StatisticsService(prisma, members);
  const matches = new MatchesService(prisma, members);

  let userId = '';
  let orgId = '';
  let homeTeamId = '';
  let awayTeamId = '';
  let p1 = '';
  let p2 = '';
  let matchId = '';
  let advancedMatchId = '';
  let scheduledMatchId = '';
  let u12MatchId = '';
  const shotId = randomUUID();

  beforeAll(async () => {
    await connectWithRetry(prisma);
    userId = await createTestUser();
    orgId = await getPersonalOrg(userId);
    const home = await prisma.team.create({
      data: {
        name: 'Home',
        colors: { primary: '#111111' },
        sport: 'FOOTBALL',
        organizationId: orgId,
        createdById: userId,
      },
    });
    const away = await prisma.team.create({
      data: {
        name: 'Away',
        colors: { primary: '#222222' },
        sport: 'FOOTBALL',
        organizationId: orgId,
        createdById: userId,
      },
    });
    homeTeamId = home.id;
    awayTeamId = away.id;
    const pl1 = await prisma.player.create({
      data: { name: 'One', organizationId: orgId, createdById: userId },
    });
    const pl2 = await prisma.player.create({
      data: { name: 'Two', organizationId: orgId, createdById: userId },
    });
    p1 = pl1.id;
    p2 = pl2.id;

    const match = await matches.create(userId, orgId, {
      sport: 'FOOTBALL',
      homeTeamId,
      awayTeamId,
      statTier: 'BASIC',
      startNow: true,
      homeLineup: [{ playerId: p1, isStarter: true }],
      awayLineup: [{ playerId: p2, isStarter: true }],
    });
    matchId = match.id;
  });

  afterAll(async () => {
    // If beforeAll failed before creating anything, skip cleanup of never-created rows.
    const matchIds = [matchId, advancedMatchId, scheduledMatchId, u12MatchId].filter(Boolean);
    if (matchIds.length > 0) {
      await prisma.event.deleteMany({ where: { matchId: { in: matchIds } } });
      await prisma.matchLineup.deleteMany({ where: { matchId: { in: matchIds } } });
      await prisma.match.deleteMany({ where: { id: { in: matchIds } } });
    }
    if (homeTeamId || awayTeamId) {
      await prisma.team.deleteMany({
        where: { id: { in: [homeTeamId, awayTeamId].filter(Boolean) } },
      });
    }
    if (p1 || p2) {
      await prisma.player.deleteMany({ where: { id: { in: [p1, p2].filter(Boolean) } } });
    }
    await prisma.$disconnect();
    await deleteTestUser(userId);
  });

  it('keeps the half length a match was created with, or football’s 45 minutes', async () => {
    expect((await matches.get(userId, matchId)).periodLengthMs).toBe(45 * 60_000);
    const u12 = await matches.create(userId, orgId, {
      sport: 'FOOTBALL',
      homeTeamId,
      awayTeamId,
      statTier: 'BASIC',
      startNow: false,
      periodLengthMs: 30 * 60_000,
      homeLineup: [],
      awayLineup: [],
    });
    u12MatchId = u12.id;
    expect(u12.periodLengthMs).toBe(30 * 60_000);
  });

  it('records a goal and derives the score', async () => {
    await events.record(userId, {
      id: randomUUID(),
      matchId,
      type: 'goal',
      side: 'HOME',
      playerId: p1,
      period: 1,
      clockMs: 60000,
    });
    const s = await stats.matchStats(userId, matchId);
    expect(s.score).toEqual([1, 0]);
  });

  it('is idempotent on the client-supplied id', async () => {
    const id = randomUUID();
    const first = await events.record(userId, {
      id,
      matchId,
      type: 'goal',
      side: 'AWAY',
      playerId: p2,
      period: 1,
      clockMs: 70000,
    });
    const second = await events.record(userId, {
      id,
      matchId,
      type: 'goal',
      side: 'AWAY',
      playerId: p2,
      period: 1,
      clockMs: 70000,
    });
    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    const s = await stats.matchStats(userId, matchId);
    expect(s.score).toEqual([1, 1]); // not double-counted
  });

  it('voids (undoes) the last event without deleting it', async () => {
    const before = await prisma.event.count({ where: { matchId } });
    await events.undoLast(userId, matchId);
    const after = await prisma.event.count({ where: { matchId } });
    expect(after).toBe(before); // nothing deleted
    const voided = await prisma.event.count({ where: { matchId, voided: true } });
    expect(voided).toBe(1);
    const s = await stats.matchStats(userId, matchId);
    expect(s.score).toEqual([1, 0]); // away goal voided
  });

  it('batch-uploads with idempotent replay', async () => {
    const newId = randomUUID();
    const existing = await prisma.event.findFirst({ where: { matchId, voided: false } });
    const result = await events.batchUpload(userId, {
      matchId,
      events: [
        {
          id: newId,
          matchId,
          type: 'goal',
          side: 'AWAY',
          playerId: p2,
          period: 2,
          clockMs: 100000,
        },
        // Replay an event already stored → should be reported as a duplicate.
        {
          id: existing!.id,
          matchId,
          type: existing!.type,
          side: existing!.side,
          period: existing!.period,
          clockMs: existing!.clockMs,
        },
      ],
    });
    expect(result.accepted).toContain(newId);
    expect(result.duplicates).toContain(existing!.id);
    const s = await stats.matchStats(userId, matchId);
    expect(s.score).toEqual([1, 1]);
  });

  it('rejects advanced event types in a BASIC match', async () => {
    await expect(
      events.record(userId, {
        id: randomUUID(),
        matchId,
        type: 'interception', // advanced-only
        side: 'HOME',
        playerId: p1,
        period: 1,
        clockMs: 80000,
      }),
    ).rejects.toThrow();
  });

  it('aggregates player career totals across the match', async () => {
    const career = await stats.playerCareer(userId, p1, 'FOOTBALL');
    expect(career.appearances).toBeGreaterThanOrEqual(1);
    expect(career.totals.find((t) => t.key === 'goal')?.value).toBe(1);
  });

  it('leaves shots and the shooting ratios out of a career with only BASIC matches', async () => {
    const career = await stats.playerCareer(userId, p1, 'FOOTBALL');
    const keys = career.totals.map((t) => t.key);
    expect(keys).not.toContain('shot');
    expect(keys).not.toContain('goal_conversion');
  });

  it("doesn't count an ADVANCED match the player is only named in until it's played", async () => {
    if (!scheduledMatchId) {
      const scheduled = await matches.create(userId, orgId, {
        sport: 'FOOTBALL',
        homeTeamId,
        awayTeamId,
        statTier: 'ADVANCED',
        startNow: false,
        homeLineup: [{ playerId: p1, isStarter: true }],
        awayLineup: [{ playerId: p2, isStarter: true }],
      });
      scheduledMatchId = scheduled.id;
    }
    const career = await stats.playerCareer(userId, p1, 'FOOTBALL');
    expect(career.totals.map((t) => t.key)).not.toContain('shot');
  });

  it('counts shots once the player has played an ADVANCED match', async () => {
    // Created once and recorded under a fixed id, so a retried run doesn't add a second match.
    if (!advancedMatchId) {
      const advanced = await matches.create(userId, orgId, {
        sport: 'FOOTBALL',
        homeTeamId,
        awayTeamId,
        statTier: 'ADVANCED',
        startNow: true,
        homeLineup: [{ playerId: p1, isStarter: true }],
        awayLineup: [{ playerId: p2, isStarter: true }],
      });
      advancedMatchId = advanced.id;
    }
    await events.record(userId, {
      id: shotId,
      matchId: advancedMatchId,
      type: 'shot',
      side: 'HOME',
      playerId: p1,
      period: 1,
      clockMs: 30000,
    });

    const career = await stats.playerCareer(userId, p1, 'FOOTBALL');
    expect(career.totals.find((t) => t.key === 'shot')?.value).toBe(1);
    // Ratios come from the ADVANCED match alone: one attempt, no goal. The BASIC match's goal
    // counts in the goal total, but nobody tapped its attempts, so it stays out of the rate.
    expect(career.totals.find((t) => t.key === 'goal')?.value).toBe(1);
    expect(career.totals.find((t) => t.key === 'goal_conversion')?.value).toBe(0);
  });

  it('refuses to void an event once the match is over', async () => {
    const advanced = await prisma.match.findUniqueOrThrow({ where: { id: advancedMatchId } });
    if (advanced.status !== 'COMPLETED') {
      await matches.clock(userId, advancedMatchId, { action: 'END' });
    }
    await expect(events.void(userId, advancedMatchId, shotId, {})).rejects.toThrow(
      /not in progress/,
    );
    const shot = await prisma.event.findUniqueOrThrow({ where: { id: shotId } });
    expect(shot.voided).toBe(false);
  });
});
