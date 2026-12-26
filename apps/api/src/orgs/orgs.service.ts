import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type {
  CreateOrgInput,
  InvitePreview,
  InviteProblem,
  OrgRole,
  UpdateOrgInput,
} from '@bleachers/types';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  comingUp,
  publicMatchInclude,
  toPublicMatch,
  toPublicTeam,
} from '../common/public-match.js';
import { MembershipService } from './membership.service.js';
import { makeSlug } from './slug.js';

const INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** Said to someone whose invite stopped working between opening its link and joining. */
const INVITE_PROBLEMS: Record<InviteProblem, string> = {
  CANCELLED: 'This invite was cancelled. Ask whoever sent it for a new one.',
  EXPIRED: 'This invite has expired. Ask whoever sent it for a new one.',
  UNKNOWN: 'This invite link doesn’t work. Ask whoever sent it for a new one.',
};

@Injectable()
export class OrgsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly members: MembershipService,
  ) {}

  async create(userId: string, input: CreateOrgInput) {
    return this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { name: input.name, slug: makeSlug(input.name), createdById: userId },
      });
      await tx.orgMembership.create({ data: { orgId: org.id, userId, role: 'OWNER' } });
      return org;
    });
  }

  async update(userId: string, orgId: string, input: UpdateOrgInput) {
    await this.members.assertMember(userId, orgId, 'OWNER');
    return this.prisma.organization.update({
      where: { id: orgId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.logo !== undefined ? { logo: input.logo } : {}),
        ...(input.isPublic !== undefined ? { isPublic: input.isPublic } : {}),
      },
    });
  }

  async listMembers(userId: string, orgId: string) {
    await this.members.assertMember(userId, orgId, 'VIEWER');
    const rows = await this.prisma.orgMembership.findMany({
      where: { orgId },
      include: { user: { select: { id: true, email: true, name: true, image: true } } },
      orderBy: { createdAt: 'asc' },
    });
    if ((await this.members.roleOf(userId, orgId)) === 'OWNER') return rows;
    // An owner has to know exactly who's in; other parents don't get their addresses. Someone who
    // gave no name goes by the first part of theirs.
    return rows.map((m) => ({
      ...m,
      user: { ...m.user, name: m.user.name || m.user.email.split('@')[0]!, email: null },
    }));
  }

  async changeRole(userId: string, orgId: string, targetUserId: string, role: OrgRole) {
    await this.members.assertMember(userId, orgId, 'OWNER');
    return this.prisma.$transaction(
      async (tx) => {
        const target = await tx.orgMembership.findUnique({
          where: { orgId_userId: { orgId, userId: targetUserId } },
        });
        if (!target) throw new NotFoundException('That person isn’t in this club');
        if (target.role === 'OWNER' && role !== 'OWNER') {
          const owners = await tx.orgMembership.count({ where: { orgId, role: 'OWNER' } });
          if (owners <= 1) {
            throw new BadRequestException('A club must keep at least one owner');
          }
        }
        return tx.orgMembership.update({
          where: { orgId_userId: { orgId, userId: targetUserId } },
          data: { role },
        });
      },
      { isolationLevel: 'Serializable' },
    );
  }

  async removeMember(userId: string, orgId: string, targetUserId: string) {
    // Owners can remove anyone; anyone can remove themselves (leave).
    if (userId !== targetUserId) await this.members.assertMember(userId, orgId, 'OWNER');
    else await this.members.assertMember(userId, orgId, 'VIEWER');
    await this.prisma.$transaction(
      async (tx) => {
        const target = await tx.orgMembership.findUnique({
          where: { orgId_userId: { orgId, userId: targetUserId } },
        });
        if (!target) throw new NotFoundException('That person isn’t in this club');
        if (target.role === 'OWNER') {
          const owners = await tx.orgMembership.count({ where: { orgId, role: 'OWNER' } });
          if (owners <= 1) {
            throw new BadRequestException('A club must keep at least one owner');
          }
        }
        await tx.orgMembership.delete({
          where: { orgId_userId: { orgId, userId: targetUserId } },
        });
      },
      { isolationLevel: 'Serializable' },
    );
    return { removed: true };
  }

  async createInvite(userId: string, orgId: string, role: OrgRole) {
    await this.members.assertMember(userId, orgId, 'OWNER');
    const invite = await this.prisma.orgInvite.create({
      data: {
        orgId,
        role,
        token: randomBytes(18).toString('base64url'),
        createdById: userId,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
    });
    return invite;
  }

  async listInvites(userId: string, orgId: string) {
    await this.members.assertMember(userId, orgId, 'OWNER');
    return this.prisma.orgInvite.findMany({
      where: { orgId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeInvite(userId: string, orgId: string, inviteId: string) {
    await this.members.assertMember(userId, orgId, 'OWNER');
    // The club too: owning one club is no say over another's invites.
    const { count } = await this.prisma.orgInvite.updateMany({
      where: { id: inviteId, orgId },
      data: { revokedAt: new Date() },
    });
    if (count === 0) throw new NotFoundException('Invite not found');
    return { revoked: true };
  }

  /** The invite a link is for, or why the link lets nobody in. */
  private async findInvite(token: string) {
    const invite = await this.prisma.orgInvite.findUnique({
      where: { token },
      include: { org: { select: { id: true, name: true } } },
    });
    if (!invite) return { problem: 'UNKNOWN' as const };
    if (invite.revokedAt) return { problem: 'CANCELLED' as const };
    if (invite.expiresAt < new Date()) return { problem: 'EXPIRED' as const };
    return { invite };
  }

  /** Public preview for the join page. */
  async invitePreview(token: string): Promise<InvitePreview> {
    const { invite, problem } = await this.findInvite(token);
    if (!invite) return { valid: false, reason: problem };
    return { valid: true, orgName: invite.org.name, role: invite.role };
  }

  async acceptInvite(userId: string, token: string) {
    const { invite, problem } = await this.findInvite(token);
    if (!invite) throw new ForbiddenException(INVITE_PROBLEMS[problem]);
    const existing = await this.prisma.orgMembership.findUnique({
      where: { orgId_userId: { orgId: invite.orgId, userId } },
    });
    if (existing) return { orgId: invite.orgId, role: existing.role, alreadyMember: true };
    const m = await this.prisma.orgMembership.create({
      data: { orgId: invite.orgId, userId, role: invite.role },
    });
    return { orgId: m.orgId, role: m.role, alreadyMember: false };
  }

  /** Public org profile: 404 unless isPublic. */
  async publicProfile(slug: string) {
    const org = await this.prisma.organization.findUnique({ where: { slug } });
    if (!org || !org.isPublic) throw new NotFoundException('Club not found');
    const teams = await this.prisma.team.findMany({
      where: { organizationId: org.id },
      orderBy: { name: 'asc' },
    });
    const recent = await this.prisma.match.findMany({
      where: { organizationId: org.id, status: { in: ['LIVE', 'PAUSED', 'COMPLETED'] } },
      orderBy: { scheduledAt: 'desc' },
      take: 20,
      include: publicMatchInclude,
    });
    const upcoming = await this.prisma.match.findMany({
      where: { organizationId: org.id, ...comingUp() },
      orderBy: { scheduledAt: 'asc' },
      take: 10,
      include: publicMatchInclude,
    });
    // Each links to the competition's public page (table and top scorers).
    const competitions = await this.prisma.competition.findMany({
      where: { organizationId: org.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, format: true },
    });
    return {
      org: { name: org.name, slug: org.slug, logo: org.logo },
      teams: teams.map(toPublicTeam),
      recentMatches: recent.map(toPublicMatch),
      upcomingMatches: upcoming.map(toPublicMatch),
      competitions,
    };
  }
}
