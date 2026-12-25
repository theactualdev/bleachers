import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  ClockActionRequest,
  CreateMatchInput,
  Sport,
  UpdateMatchInput,
} from '@bleachers/types';
import {
  applyClockAction,
  canChangePeriodLength,
  ClockTransitionError,
  getSportConfig,
  hasSportConfig,
  periodTiming,
} from '@bleachers/sport-engine';
import { PrismaService } from '../prisma/prisma.service.js';
import { MembershipService } from '../orgs/membership.service.js';
import { scoreFrom, scoringEvents } from '../common/public-match.js';
import { toLineup, toMatch, toTeam } from '../common/serialize.js';

@Injectable()
export class MatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly members: MembershipService,
  ) {}

  /** Resolve a match's org and assert the caller holds at least `minRole` in it. */
  private async orgOf(matchId: string): Promise<string> {
    const match = await this.prisma.match.findUnique({
      where: { id: matchId },
      select: { organizationId: true },
    });
    if (!match) throw new NotFoundException('Match not found');
    return match.organizationId;
  }

  /**
   * A match may only be filed under a competition in its own org, and of its own sport.
   * Nothing in the schema enforces either — `competitionId` is a bare nullable FK — so
   * without this check one org could push fixtures into another org's league table, and a
   * basketball result could land in a football table.
   */
  private async assertCompetitionFits(competitionId: string | null, orgId: string, sport: Sport) {
    if (!competitionId) return;
    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      select: { organizationId: true, sport: true },
    });
    if (!competition || competition.organizationId !== orgId) {
      throw new BadRequestException('Competition must belong to the active organization');
    }
    if (competition.sport !== sport) {
      throw new BadRequestException('Competition must be for the same sport as the match');
    }
  }

  /** The club's matches, each with its score, so a list never has to ask for them one by one. */
  async list(userId: string, orgId: string, teamId?: string, competitionId?: string) {
    await this.members.assertMember(userId, orgId, 'VIEWER');
    const matches = await this.prisma.match.findMany({
      where: {
        organizationId: orgId,
        ...(teamId ? { OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }] } : {}),
        ...(competitionId ? { competitionId } : {}),
      },
      orderBy: { scheduledAt: 'desc' },
      include: { homeTeam: true, awayTeam: true, events: scoringEvents },
    });
    return matches.map((m) => ({
      ...toMatch(m),
      score: scoreFrom(m),
      homeTeam: toTeam(m.homeTeam),
      awayTeam: toTeam(m.awayTeam),
    }));
  }

  async get(userId: string, id: string) {
    const match = await this.prisma.match.findUnique({
      where: { id },
      include: { homeTeam: true, awayTeam: true, lineups: true },
    });
    if (!match) throw new NotFoundException('Match not found');
    await this.members.assertMember(userId, match.organizationId, 'VIEWER');
    return {
      ...toMatch(match),
      homeTeam: toTeam(match.homeTeam),
      awayTeam: toTeam(match.awayTeam),
      lineups: match.lineups.map(toLineup),
    };
  }

  /**
   * Single-call, transactional match creation — the backbone of the "<30 second" flow.
   * Validates the sport is supported, teams exist, belong to the active org, and match the
   * sport, then persists the match and both lineups atomically.
   *
   * Idempotent on the id the phone picked: asked again after its answer was lost, it gives back
   * the match it already made.
   */
  async create(userId: string, orgId: string, input: CreateMatchInput) {
    await this.members.assertMember(userId, orgId, 'SCORER');
    const already = await this.alreadyCreated(userId, orgId, input.id);
    if (already) return already;

    if (!hasSportConfig(input.sport)) {
      throw new BadRequestException(`Sport "${input.sport}" is not supported yet`);
    }

    const [homeTeam, awayTeam] = await Promise.all([
      this.prisma.team.findUnique({ where: { id: input.homeTeamId } }),
      this.prisma.team.findUnique({ where: { id: input.awayTeamId } }),
    ]);
    if (!homeTeam || !awayTeam) throw new BadRequestException('Both teams must exist');
    if (homeTeam.organizationId !== orgId || awayTeam.organizationId !== orgId) {
      throw new BadRequestException('Both teams must belong to the active organization');
    }
    if (homeTeam.sport !== input.sport || awayTeam.sport !== input.sport) {
      throw new BadRequestException('Both teams must match the selected sport');
    }

    await this.assertCompetitionFits(input.competitionId ?? null, orgId, input.sport);

    const lineupPlayerIds = [
      ...new Set([...input.homeLineup, ...input.awayLineup].map((l) => l.playerId)),
    ];
    if (lineupPlayerIds.length > 0) {
      const owned = await this.prisma.player.count({
        where: { id: { in: lineupPlayerIds }, organizationId: orgId },
      });
      if (owned !== lineupPlayerIds.length) {
        throw new BadRequestException('All lineup players must belong to the active organization');
      }
    }

    const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : new Date();

    const save = this.prisma.$transaction(async (tx) => {
      const created = await tx.match.create({
        data: {
          id: input.id,
          sport: input.sport,
          homeTeamId: input.homeTeamId,
          awayTeamId: input.awayTeamId,
          venue: input.venue?.trim() || null,
          scheduledAt,
          status: input.startNow ? 'LIVE' : 'SCHEDULED',
          periodStartedAt: input.startNow ? new Date() : null,
          pausedElapsedMs: 0,
          currentPeriod: 1,
          periodLengthMs:
            input.periodLengthMs ?? getSportConfig(input.sport).periods.periodLengthMs,
          statTier: input.statTier,
          competitionId: input.competitionId ?? null,
          organizationId: orgId,
          createdById: userId,
        },
      });

      const lineupRows = [
        ...input.homeLineup.map((l) => ({ ...l, side: 'HOME' as const })),
        ...input.awayLineup.map((l) => ({ ...l, side: 'AWAY' as const })),
      ];
      if (lineupRows.length > 0) {
        await tx.matchLineup.createMany({
          data: lineupRows.map((l) => ({
            matchId: created.id,
            side: l.side,
            playerId: l.playerId,
            isStarter: l.isStarter ?? true,
            jerseyNumberOverride: l.jerseyNumberOverride ?? null,
          })),
          skipDuplicates: true,
        });
      }

      return created;
    });

    try {
      return await this.get(userId, (await save).id);
    } catch (error) {
      // The same request twice at once: the other one got there first.
      const taken = error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
      const theirs = taken ? await this.alreadyCreated(userId, orgId, input.id) : null;
      if (theirs) return theirs;
      throw error;
    }
  }

  /** The match this id already belongs to, if any. Never another club's. */
  private async alreadyCreated(userId: string, orgId: string, id: string | undefined) {
    if (!id) return null;
    const match = await this.prisma.match.findUnique({
      where: { id },
      select: { organizationId: true },
    });
    if (!match) return null;
    if (match.organizationId !== orgId) throw new BadRequestException('That match id is taken');
    return this.get(userId, id);
  }

  /**
   * Removes a match for good, with its lineups and events, for one started by mistake. Owners
   * only: it can't be undone, and it's the one exception to events never being deleted
   * (docs/adr/0001-event-sourcing.md). Every stat is worked out from the events that are left,
   * so careers and league tables put themselves right.
   */
  async delete(userId: string, id: string): Promise<void> {
    await this.members.assertMember(userId, await this.orgOf(id), 'OWNER');
    const { count } = await this.prisma.match.deleteMany({ where: { id } });
    if (count === 0) throw new NotFoundException('Match not found');
  }

  async update(userId: string, id: string, input: UpdateMatchInput) {
    const existing = await this.prisma.match.findUnique({
      where: { id },
      select: {
        organizationId: true,
        sport: true,
        status: true,
        currentPeriod: true,
        periodLengthMs: true,
      },
    });
    if (!existing) throw new NotFoundException('Match not found');
    await this.members.assertMember(userId, existing.organizationId, 'SCORER');
    const newHalfLength =
      input.periodLengthMs !== undefined && input.periodLengthMs !== existing.periodLengthMs;
    if (newHalfLength && !canChangePeriodLength(existing)) {
      throw new BadRequestException("The half length can't change once the first half is over");
    }
    if (input.competitionId !== undefined) {
      await this.assertCompetitionFits(
        input.competitionId,
        existing.organizationId,
        existing.sport,
      );
    }
    const match = await this.prisma.match.update({
      where: { id },
      data: {
        ...(input.venue !== undefined ? { venue: input.venue?.trim() || null } : {}),
        ...(input.scheduledAt !== undefined ? { scheduledAt: new Date(input.scheduledAt) } : {}),
        ...(newHalfLength ? { periodLengthMs: input.periodLengthMs } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.statTier !== undefined ? { statTier: input.statTier } : {}),
        ...(input.competitionId !== undefined ? { competitionId: input.competitionId } : {}),
      },
    });
    return toMatch(match);
  }

  /**
   * All lifecycle/clock transitions go through here so the clock math is
   * applied server-side and atomically with the status change. Invalid
   * transitions surface as 400s with the engine's message.
   */
  async clock(userId: string, id: string, input: ClockActionRequest) {
    await this.members.assertMember(userId, await this.orgOf(id), 'SCORER');
    const m = await this.prisma.match.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Match not found');

    const timing = periodTiming(getSportConfig(m.sport).periods, m.periodLengthMs);
    // A change that waited in a scorer's offline queue happened when they tapped it.
    const at = Date.now() - (input.ageMs ?? 0);

    let next;
    try {
      next = applyClockAction(
        {
          status: m.status,
          periodStartedAt: m.periodStartedAt?.toISOString() ?? null,
          pausedElapsedMs: m.pausedElapsedMs,
          currentPeriod: m.currentPeriod,
        },
        input,
        at,
        timing,
      );
    } catch (err) {
      if (err instanceof ClockTransitionError) throw new BadRequestException(err.message);
      throw err;
    }

    const updated = await this.prisma.match.update({
      where: { id },
      data: {
        status: next.status,
        periodStartedAt: next.periodStartedAt ? new Date(next.periodStartedAt) : null,
        pausedElapsedMs: next.pausedElapsedMs,
        currentPeriod: next.currentPeriod,
      },
    });
    return toMatch(updated);
  }
}
