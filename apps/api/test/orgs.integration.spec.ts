import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { OrgsService } from '../src/orgs/orgs.service';
import { MembershipService } from '../src/orgs/membership.service';
import { connectWithRetry, createTestUser, deleteTestUser, getPersonalOrg } from './helpers/auth';

describe('Organizations (integration)', () => {
  const prisma = new PrismaService();
  const members = new MembershipService(prisma);
  const orgs = new OrgsService(prisma, members);

  let ownerId = '';
  let joinerId = '';
  let orgId = '';

  beforeAll(async () => {
    await connectWithRetry(prisma);
    ownerId = await createTestUser();
    joinerId = await createTestUser();
    const org = await orgs.create(ownerId, { name: 'Test League' });
    orgId = org.id;
  });

  afterAll(async () => {
    if (orgId) {
      // Teams and matches don't cascade with their org; clear them first.
      await prisma.match.deleteMany({ where: { organizationId: orgId } });
      await prisma.team.deleteMany({ where: { organizationId: orgId } });
      await prisma.organization.deleteMany({ where: { id: orgId } });
    }
    await prisma.$disconnect();
    await deleteTestUser(ownerId);
    await deleteTestUser(joinerId);
  });

  it('signup trigger provisioned a personal org for each new user', async () => {
    const personal = await getPersonalOrg(ownerId);
    expect(personal).toBeTruthy();
    const role = await members.roleOf(ownerId, personal);
    expect(role).toBe('OWNER');
  });

  it('non-members are rejected', async () => {
    await expect(members.assertMember(joinerId, orgId, 'VIEWER')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('invite accept creates membership with the invite role, idempotently', async () => {
    const invite = await orgs.createInvite(ownerId, orgId, 'SCORER');
    const first = await orgs.acceptInvite(joinerId, invite.token);
    expect(first).toMatchObject({ orgId, role: 'SCORER', alreadyMember: false });
    const second = await orgs.acceptInvite(joinerId, invite.token);
    expect(second.alreadyMember).toBe(true);
    await expect(members.assertMember(joinerId, orgId, 'SCORER')).resolves.toBeUndefined();
    await expect(members.assertMember(joinerId, orgId, 'OWNER')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('only an owner sees members’ email addresses; the rest still see who they are', async () => {
    // Test users sign up by email and give no name, like most people here.
    const { email } = await prisma.profile.findUniqueOrThrow({ where: { id: ownerId } });
    const seenBy = async (id: string) =>
      (await orgs.listMembers(id, orgId)).find((m) => m.userId === ownerId)!.user;
    expect((await seenBy(ownerId)).email).toBe(email);
    expect(await seenBy(joinerId)).toMatchObject({ email: null, name: email.split('@')[0] });
  });

  it('revoked invites stop working', async () => {
    const invite = await orgs.createInvite(ownerId, orgId, 'VIEWER');
    await orgs.revokeInvite(ownerId, orgId, invite.id);
    await expect(orgs.acceptInvite(joinerId, invite.token)).rejects.toThrow(ForbiddenException);
    expect(await orgs.invitePreview(invite.token)).toEqual({ valid: false, reason: 'CANCELLED' });
  });

  it('a link that no longer works says why', async () => {
    const invite = await orgs.createInvite(ownerId, orgId, 'VIEWER');
    expect(await orgs.invitePreview(invite.token)).toMatchObject({ valid: true, role: 'VIEWER' });
    await prisma.orgInvite.update({
      where: { id: invite.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    expect(await orgs.invitePreview(invite.token)).toEqual({ valid: false, reason: 'EXPIRED' });
    await expect(orgs.acceptInvite(joinerId, invite.token)).rejects.toThrow('has expired');
    expect(await orgs.invitePreview('never-made')).toEqual({ valid: false, reason: 'UNKNOWN' });
  });

  it('an owner can’t cancel another club’s invite', async () => {
    const invite = await orgs.createInvite(ownerId, orgId, 'VIEWER');
    const elsewhere = await getPersonalOrg(joinerId);
    await expect(orgs.revokeInvite(joinerId, elsewhere, invite.id)).rejects.toThrow(
      NotFoundException,
    );
    expect(await orgs.invitePreview(invite.token)).toMatchObject({ valid: true });
  });

  it('the last owner cannot leave or be demoted', async () => {
    await expect(orgs.changeRole(ownerId, orgId, ownerId, 'SCORER')).rejects.toThrow(
      BadRequestException,
    );
    await expect(orgs.removeMember(ownerId, orgId, ownerId)).rejects.toThrow(BadRequestException);
  });

  it('public profile 404s while private and serves teams when public', async () => {
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    await expect(orgs.publicProfile(org.slug)).rejects.toThrow();
    await orgs.update(ownerId, orgId, { isPublic: true });
    const profile = await orgs.publicProfile(org.slug);
    expect(profile.org.name).toBe('Test League');
    expect(Array.isArray(profile.teams)).toBe(true);
  });

  it('public profile gives each recent match its score, leaving voided goals out', async () => {
    const team = (name: string) =>
      prisma.team.create({
        data: {
          name,
          colors: { primary: '#111111' },
          sport: 'FOOTBALL',
          organizationId: orgId,
          createdById: ownerId,
        },
      });
    const home = await team('Public Home');
    const away = await team('Public Away');
    const match = await prisma.match.create({
      data: {
        sport: 'FOOTBALL',
        homeTeamId: home.id,
        awayTeamId: away.id,
        scheduledAt: new Date(),
        status: 'COMPLETED',
        organizationId: orgId,
        createdById: ownerId,
      },
    });
    const goal = (side: 'HOME' | 'AWAY', voided = false) => ({
      id: randomUUID(),
      matchId: match.id,
      type: 'goal',
      side,
      period: 1,
      recordedById: ownerId,
      voided,
    });
    await prisma.event.createMany({
      data: [goal('HOME'), goal('HOME'), goal('AWAY'), goal('AWAY', true)],
    });

    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const profile = await orgs.publicProfile(org.slug);
    const recent = profile.recentMatches.find((m) => m.id === match.id);
    expect(recent?.homeScore).toBe(2);
    expect(recent?.awayScore).toBe(1);
  });

  it('public profile keeps a paused match (half-time) in its recent matches', async () => {
    const [home, away] = await prisma.team.findMany({
      where: { organizationId: orgId },
      orderBy: { name: 'asc' },
      take: 2,
    });
    const paused = await prisma.match.create({
      data: {
        sport: 'FOOTBALL',
        homeTeamId: home!.id,
        awayTeamId: away!.id,
        scheduledAt: new Date(),
        status: 'PAUSED',
        organizationId: orgId,
        createdById: ownerId,
      },
    });
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const profile = await orgs.publicProfile(org.slug);
    expect(profile.recentMatches.map((m) => m.id)).toContain(paused.id);
  });

  it('public profile lists the fixtures coming up, soonest first, apart from results', async () => {
    const [home, away] = await prisma.team.findMany({
      where: { organizationId: orgId },
      orderBy: { name: 'asc' },
      take: 2,
    });
    const day = 24 * 60 * 60_000;
    const fixture = (inDays: number) =>
      prisma.match.create({
        data: {
          sport: 'FOOTBALL',
          homeTeamId: home!.id,
          awayTeamId: away!.id,
          scheduledAt: new Date(Date.now() + inDays * day),
          status: 'SCHEDULED',
          organizationId: orgId,
          createdById: ownerId,
        },
      });
    const nextWeek = await fixture(7);
    const tomorrow = await fixture(1);
    // Never played and long past: a fixture that fell through, not one coming up.
    const stale = await fixture(-3);

    const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
    const profile = await orgs.publicProfile(org.slug);
    const upcoming = profile.upcomingMatches.map((m) => m.id);
    expect(upcoming.indexOf(tomorrow.id)).toBeGreaterThanOrEqual(0);
    expect(upcoming.indexOf(tomorrow.id)).toBeLessThan(upcoming.indexOf(nextWeek.id));
    expect(upcoming).not.toContain(stale.id);
    expect(profile.recentMatches.map((m) => m.id)).not.toContain(tomorrow.id);
  });
});
