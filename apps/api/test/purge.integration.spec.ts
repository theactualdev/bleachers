import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { findBlockers, purge } from '../scripts/lib/purge.js';
import { connectWithRetry, createTestUser, getPersonalOrg } from './helpers/auth';

/**
 * The purge deletes its target users and orgs and must leave every other org
 * exactly as it was. findBlockers has to name each kept row the delete would
 * remove, blank or trip over, so the run stops instead.
 *
 * Runs against the test project with ids this file chose, so it never selects
 * anyone else's data; it purges its own two users and orgs at the end.
 */
describe('purge-test-data blockers (integration)', () => {
  const prisma = new PrismaClient();

  let target = '';
  let kept = '';
  let targetOrg = '';
  let keptOrg = '';
  let targetTeam = '';
  let targetPlayer = '';
  let targetCompetition = '';
  let keptHome = '';
  let keptAway = '';
  let keptMatch = '';

  const team = (name: string, organizationId: string, createdById: string) =>
    prisma.team.create({
      data: {
        name,
        organizationId,
        createdById,
        colors: { primary: '#101010' },
        sport: 'FOOTBALL',
      },
    });
  const match = (homeTeamId: string, awayTeamId: string, competitionId: string | null = null) =>
    prisma.match.create({
      data: {
        sport: 'FOOTBALL',
        homeTeamId,
        awayTeamId,
        competitionId,
        scheduledAt: new Date(),
        organizationId: keptOrg,
        createdById: kept,
      },
    });
  const event = (data: { playerId?: string; voidedById?: string }) =>
    prisma.event.create({
      data: {
        id: randomUUID(),
        matchId: keptMatch,
        type: 'goal',
        side: 'HOME',
        period: 1,
        recordedById: kept,
        ...data,
        ...(data.voidedById ? { voided: true, voidedAt: new Date() } : {}),
      },
    });

  const blockers = () => findBlockers(prisma, [target], [targetOrg]);

  beforeAll(async () => {
    await connectWithRetry(prisma);
    target = await createTestUser();
    kept = await createTestUser();
    targetOrg = await getPersonalOrg(target);
    keptOrg = await getPersonalOrg(kept);

    targetTeam = (await team('Purged FC', targetOrg, target)).id;
    targetPlayer = (
      await prisma.player.create({
        data: { name: 'Purged Player', organizationId: targetOrg, createdById: target },
      })
    ).id;
    targetCompetition = (
      await prisma.competition.create({
        data: {
          name: 'Purged Cup',
          sport: 'FOOTBALL',
          format: 'ROUND_ROBIN',
          organizationId: targetOrg,
          createdById: target,
        },
      })
    ).id;

    keptHome = (await team('Kept Home', keptOrg, kept)).id;
    keptAway = (await team('Kept Away', keptOrg, kept)).id;
    keptMatch = (await match(keptHome, keptAway)).id;
  });

  afterAll(async () => {
    // Both orgs at once: whatever a failed test left linked goes with them.
    if (target && kept) await purge(prisma, [target, kept], [targetOrg, keptOrg]);
    await prisma.$disconnect();
  });

  it('finds nothing while the targets keep to their own org', async () => {
    const found = await blockers();
    expect(Object.values(found).every((n) => n === 0)).toBe(true);
  });

  it('counts a row a target user created in a kept org', async () => {
    const row = await team('Made By Target', keptOrg, target);
    try {
      expect((await blockers()).createdByTarget).toBe(1);
    } finally {
      await prisma.team.delete({ where: { id: row.id } });
    }
  });

  it('counts a kept event a target user voided', async () => {
    const row = await event({ voidedById: target });
    try {
      expect((await blockers()).voidedByTarget).toBe(1);
    } finally {
      await prisma.event.delete({ where: { id: row.id } });
    }
  });

  it('counts a kept event naming a purged player', async () => {
    const row = await event({ playerId: targetPlayer });
    try {
      expect((await blockers()).eventsNamingPurgedPlayer).toBe(1);
    } finally {
      await prisma.event.delete({ where: { id: row.id } });
    }
  });

  it('counts a kept roster entry naming a purged player', async () => {
    const row = await prisma.rosterEntry.create({
      data: { teamId: keptHome, playerId: targetPlayer },
    });
    try {
      expect((await blockers()).rosterEntriesNamingPurgedPlayer).toBe(1);
    } finally {
      await prisma.rosterEntry.delete({ where: { id: row.id } });
    }
  });

  it('counts a kept lineup entry naming a purged player', async () => {
    const row = await prisma.matchLineup.create({
      data: { matchId: keptMatch, side: 'HOME', playerId: targetPlayer },
    });
    try {
      expect((await blockers()).lineupsNamingPurgedPlayer).toBe(1);
    } finally {
      await prisma.matchLineup.delete({ where: { id: row.id } });
    }
  });

  it('counts a kept match in a purged competition', async () => {
    const row = await match(keptHome, keptAway, targetCompetition);
    try {
      expect((await blockers()).matchesInPurgedCompetition).toBe(1);
    } finally {
      await prisma.match.delete({ where: { id: row.id } });
    }
  });

  it('counts a kept match against a purged team', async () => {
    const row = await match(keptHome, targetTeam);
    try {
      expect((await blockers()).matchesAgainstPurgedTeam).toBe(1);
    } finally {
      await prisma.match.delete({ where: { id: row.id } });
    }
  });
});
