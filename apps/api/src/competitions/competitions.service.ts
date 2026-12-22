import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateCompetitionInput,
  StandingsEntry,
  TopScorer,
  UpdateCompetitionInput,
} from '@bleachers/types';
import { computeStandings, getSportConfig, reduceMatch } from '@bleachers/sport-engine';
import { PrismaService } from '../prisma/prisma.service.js';
import { MembershipService } from '../orgs/membership.service.js';
import { toCompetition, toEvent } from '../common/serialize.js';

@Injectable()
export class CompetitionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly members: MembershipService,
  ) {}

  /** The competition's org, for authorising by id alone. */
  private async orgOf(id: string): Promise<string> {
    const c = await this.prisma.competition.findUnique({
      where: { id },
      select: { organizationId: true },
    });
    if (!c) throw new NotFoundException('Competition not found');
    return c.organizationId;
  }

  async list(userId: string, orgId: string) {
    await this.members.assertMember(userId, orgId, 'VIEWER');
    const rows = await this.prisma.competition.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toCompetition);
  }

  async get(userId: string, id: string) {
    await this.members.assertMember(userId, await this.orgOf(id), 'VIEWER');
    const c = await this.prisma.competition.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Competition not found');
    return toCompetition(c);
  }

  async create(userId: string, orgId: string, input: CreateCompetitionInput) {
    await this.members.assertMember(userId, orgId, 'SCORER');
    const c = await this.prisma.competition.create({
      data: {
        name: input.name,
        sport: input.sport,
        format: input.format,
        createdById: userId,
        organizationId: orgId,
      },
    });
    return toCompetition(c);
  }

  async update(userId: string, id: string, input: UpdateCompetitionInput) {
    await this.members.assertMember(userId, await this.orgOf(id), 'SCORER');
    const c = await this.prisma.competition.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.format !== undefined ? { format: input.format } : {}),
      },
    });
    return toCompetition(c);
  }

  /**
   * League table, derived from this competition's COMPLETED matches only.
   * An in-progress match has no result to contribute.
   */
  async standings(userId: string, id: string): Promise<StandingsEntry[]> {
    const orgId = await this.orgOf(id);
    await this.members.assertMember(userId, orgId, 'VIEWER');
    return tableOf(await this.matchesOf(id, orgId, { completedOnly: true }));
  }

  /** Scorers across the competition's COMPLETED matches (see `scorersOf`). */
  async topScorers(userId: string, id: string): Promise<TopScorer[]> {
    const orgId = await this.orgOf(id);
    await this.members.assertMember(userId, orgId, 'VIEWER');
    return this.scorersOf(await this.matchesOf(id, orgId, { completedOnly: true }));
  }

  /**
   * The competition's public page, for anyone with the link and no account: the same way a
   * match's public page works. The table and top scorers, each match with its score, and the club
   * that runs it, with its slug only when the club's own page is public.
   */
  async publicView(id: string) {
    const c = await this.prisma.competition.findUnique({
      where: { id },
      include: { organization: { select: { name: true, slug: true, isPublic: true } } },
    });
    if (!c) throw new NotFoundException('Competition not found');

    const matches = await this.matchesOf(id, c.organizationId, { completedOnly: false });
    const completed = matches.filter((m) => m.status === 'COMPLETED');
    return {
      competition: { id: c.id, name: c.name, sport: c.sport, format: c.format },
      club: {
        name: c.organization.name,
        slug: c.organization.isPublic ? c.organization.slug : null,
      },
      standings: tableOf(completed),
      topScorers: await this.scorersOf(completed),
      matches: matches.map((m) => {
        const stats = reduceMatch(getSportConfig(m.sport), m.id, m.events.map(toEvent), m.statTier);
        const team = (t: (typeof m)['homeTeam']) => ({
          id: t.id,
          name: t.name,
          colors: t.colors,
          logo: t.logo,
        });
        return {
          id: m.id,
          status: m.status,
          scheduledAt: m.scheduledAt.toISOString(),
          // The clock, so a row can say half time rather than paused.
          sport: m.sport,
          periodStartedAt: m.periodStartedAt?.toISOString() ?? null,
          pausedElapsedMs: m.pausedElapsedMs,
          currentPeriod: m.currentPeriod,
          periodLengthMs: m.periodLengthMs,
          homeTeam: team(m.homeTeam),
          awayTeam: team(m.awayTeam),
          homeScore: stats.score[0],
          awayScore: stats.score[1],
        };
      }),
    };
  }

  /**
   * The competition's matches with their teams and live (non-voided) events, newest first.
   * Scoped by org as well as competition: the FK is a bare nullable column, so a match from
   * another org that names this competition must not reach the table.
   */
  private matchesOf(id: string, orgId: string, { completedOnly }: { completedOnly: boolean }) {
    return this.prisma.match.findMany({
      where: {
        competitionId: id,
        organizationId: orgId,
        ...(completedOnly ? { status: 'COMPLETED' as const } : {}),
      },
      orderBy: { scheduledAt: 'desc' },
      include: {
        homeTeam: true,
        awayTeam: true,
        events: { where: { voided: false } },
      },
    });
  }

  /**
   * Scorers across the given matches. Scoring events are whatever the sport config
   * marks as scoring — the same judgement the timeline uses — so this stays
   * correct for sports where a score is not one goal. An event the config credits
   * to the opposing side (an own goal) counts for neither player.
   */
  private async scorersOf(matches: MatchWithEvents[]): Promise<TopScorer[]> {
    const goals = new Map<string, number>();
    for (const m of matches) {
      const config = getSportConfig(m.sport);
      const stats = reduceMatch(config, m.id, m.events.map(toEvent), m.statTier);
      for (const entry of stats.timeline) {
        if (!entry.playerId || entry.scoringSide !== entry.side) continue;
        goals.set(entry.playerId, (goals.get(entry.playerId) ?? 0) + 1);
      }
    }
    if (goals.size === 0) return [];

    const players = await this.prisma.player.findMany({
      where: { id: { in: [...goals.keys()] } },
      select: { id: true, name: true },
    });
    const names = new Map(players.map((p) => [p.id, p.name]));

    return [...goals.entries()]
      .map(([playerId, count]) => ({
        playerId,
        playerName: names.get(playerId) ?? 'Player',
        goals: count,
      }))
      .sort((a, b) => b.goals - a.goals || a.playerName.localeCompare(b.playerName));
  }
}

type MatchWithEvents = Awaited<ReturnType<CompetitionsService['matchesOf']>>[number];

/** The league table from the given (COMPLETED) matches, sorted by the engine. */
function tableOf(matches: MatchWithEvents[]): StandingsEntry[] {
  const names = new Map<string, string>();
  const results = matches.map((m) => {
    const config = getSportConfig(m.sport);
    const stats = reduceMatch(config, m.id, m.events.map(toEvent), m.statTier);
    names.set(m.homeTeam.id, m.homeTeam.name);
    names.set(m.awayTeam.id, m.awayTeam.name);
    return {
      homeTeamId: m.homeTeamId,
      awayTeamId: m.awayTeamId,
      homeGoals: stats.score[0],
      awayGoals: stats.score[1],
    };
  });

  return computeStandings(results).map((row) => ({
    ...row,
    teamName: names.get(row.teamId) ?? 'Team',
  }));
}
