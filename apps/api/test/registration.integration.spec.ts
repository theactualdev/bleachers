import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { TeamsService } from '../src/teams/teams.service';
import { MembershipService } from '../src/orgs/membership.service';
import { connectWithRetry, createTestUser, deleteTestUser, getPersonalOrg } from './helpers/auth';

/**
 * Composite team registration: a single call creates a team, its team-born
 * players, and their roster entries atomically. Players no longer have a
 * standalone creation path — they are always born onto a team.
 */
describe('Composite team registration (integration)', () => {
  const prisma = new PrismaService();
  const members = new MembershipService(prisma);
  const teams = new TeamsService(prisma, members);

  let ownerId = '';
  let intruderId = '';
  let ownerOrg = '';
  let intruderOrg = '';
  const teamIds: string[] = [];

  beforeAll(async () => {
    await connectWithRetry(prisma);
    ownerId = await createTestUser();
    intruderId = await createTestUser();
    ownerOrg = await getPersonalOrg(ownerId);
    intruderOrg = await getPersonalOrg(intruderId);
  });

  afterAll(async () => {
    if (teamIds.length) {
      await prisma.rosterEntry.deleteMany({ where: { teamId: { in: teamIds } } });
      await prisma.team.deleteMany({ where: { id: { in: teamIds } } });
    }
    await prisma.$disconnect();
    await deleteTestUser(ownerId);
    await deleteTestUser(intruderId);
  });

  it('registers a team with its roster in one call, org-stamped throughout', async () => {
    const result = await teams.register(ownerId, ownerOrg, {
      name: 'Sunday League FC',
      colors: { primary: '#112233' },
      players: [
        { name: 'Alice Striker', jerseyNumber: '9' },
        { name: 'Bob Keeper', jerseyNumber: '1' },
      ],
    });
    teamIds.push(result.team.id);

    expect(result.team.name).toBe('Sunday League FC');
    const row = await prisma.team.findUniqueOrThrow({ where: { id: result.team.id } });
    expect(row.organizationId).toBe(ownerOrg);

    expect(result.roster).toHaveLength(2);
    // Roster order must match the submitted players array exactly — not just as a set.
    const names = result.roster.map((r) => r.player.name);
    expect(names).toEqual(['Alice Striker', 'Bob Keeper']);
    const jerseys = result.roster.map((r) => r.jerseyNumber);
    expect(jerseys).toEqual(['9', '1']);
    for (const entry of result.roster) {
      expect(entry.teamId).toBe(result.team.id);
      const playerRow = await prisma.player.findUniqueOrThrow({ where: { id: entry.playerId } });
      expect(playerRow.organizationId).toBe(ownerOrg);
      expect(entry.player.id).toBe(entry.playerId);
    }
  });

  it('registers a team with an empty roster', async () => {
    const result = await teams.register(ownerId, ownerOrg, {
      name: 'Empty Roster FC',
      colors: { primary: '#445566' },
      players: [],
    });
    teamIds.push(result.team.id);
    expect(result.roster).toEqual([]);
  });

  it('adds a team-born player and roster entry atomically', async () => {
    const team = await teams.register(ownerId, ownerOrg, {
      name: 'Add Player FC',
      colors: { primary: '#778899' },
      players: [],
    });
    teamIds.push(team.team.id);

    const entry = await teams.addPlayer(ownerId, team.team.id, { name: 'Late Signing' });
    expect(entry.teamId).toBe(team.team.id);
    expect(entry.player.name).toBe('Late Signing');

    const playerRow = await prisma.player.findUniqueOrThrow({ where: { id: entry.playerId } });
    expect(playerRow.organizationId).toBe(ownerOrg);
    const rosterRow = await prisma.rosterEntry.findUniqueOrThrow({
      where: { teamId_playerId: { teamId: team.team.id, playerId: entry.playerId } },
    });
    expect(rosterRow.playerId).toBe(entry.playerId);
  });

  it('leaves no orphan player row when addPlayer targets a nonexistent team', async () => {
    const bogusTeamId = '00000000-0000-0000-0000-000000000000';
    const uniqueName = `Ghost Player ${Date.now()}`;
    await expect(teams.addPlayer(ownerId, bogusTeamId, { name: uniqueName })).rejects.toThrow(
      NotFoundException,
    );
    const orphan = await prisma.player.findFirst({ where: { name: uniqueName } });
    expect(orphan).toBeNull();
  });

  it('adds a whole list of players to a team that already has some, or none of them', async () => {
    const { team } = await teams.register(ownerId, ownerOrg, {
      name: 'Bulk Add FC',
      colors: { primary: '#123456' },
      players: [{ name: 'Already Here' }],
    });
    teamIds.push(team.id);

    const added = await teams.addPlayers(ownerId, team.id, {
      players: [{ name: 'New Nine', jerseyNumber: '9' }, { name: 'New Nobody' }],
    });
    // Only the new ones, in the order they were given.
    expect(added.map((r) => [r.player.name, r.jerseyNumber])).toEqual([
      ['New Nine', '9'],
      ['New Nobody', null],
    ]);
    expect(await prisma.rosterEntry.count({ where: { teamId: team.id } })).toBe(3);
    const row = await prisma.player.findUniqueOrThrow({ where: { id: added[0]!.playerId } });
    expect(row.organizationId).toBe(ownerOrg);

    // Someone from another club can't, and nothing is left behind.
    const name = `Intruder ${Date.now()}`;
    await expect(teams.addPlayers(intruderId, team.id, { players: [{ name }] })).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      teams.addPlayers(ownerId, '00000000-0000-0000-0000-000000000000', { players: [{ name }] }),
    ).rejects.toThrow(NotFoundException);
    expect(await prisma.player.count({ where: { name } })).toBe(0);
  });

  it('rejects registering a team into an org the caller does not belong to', async () => {
    await expect(
      teams.register(intruderId, ownerOrg, {
        name: 'Hostile Takeover FC',
        colors: { primary: '#990000' },
        players: [],
      }),
    ).rejects.toThrow(ForbiddenException);
  });
});
