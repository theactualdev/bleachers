/**
 * The queries behind scripts/purge-test-data.ts, kept apart from the CLI so a
 * test can run them against ids it chose.
 */
import type { PrismaClient } from '@prisma/client';

type Ids = string[];

/** `count(*)` comes back as a bigint; every query here aliases it `n`. */
const toCount = (rows: { n: bigint | number }[]): number => Number(rows[0]?.n ?? 0);

/**
 * Users: `@bleachers.test` accounts created more than `olderThanMinutes` ago.
 * Orgs: those with no member outside the target users, which includes
 * memberless orgs older than the same window.
 */
export async function findTargets(prisma: PrismaClient, olderThanMinutes: number) {
  const users = await prisma.$queryRaw<{ id: string }[]>`
    select id::text from auth.users
    where lower(email) like '%@bleachers.test'
      and created_at < now() - make_interval(mins => ${olderThanMinutes}::int)`;
  const userIds: Ids = users.map((u) => u.id);

  // An org is a target when no member is a kept user. Memberless orgs carry
  // no user age, so they get the same window by their own createdAt.
  const orgs = await prisma.$queryRaw<{ id: string; memberless: boolean; byKeptUser: boolean }[]>`
    select o.id::text,
           not exists (select 1 from org_membership m where m."orgId" = o.id) as memberless,
           exists (
             select 1 from auth.users u
             where u.id = o."createdById" and u.id <> all(${userIds}::uuid[])
           ) as "byKeptUser"
    from organization o
    where not exists (
      select 1 from org_membership m
      where m."orgId" = o.id and m."userId" <> all(${userIds}::uuid[])
    )
    and (
      exists (select 1 from org_membership m where m."orgId" = o.id)
      or o."createdAt" < now() - make_interval(mins => ${olderThanMinutes}::int)
    )`;
  return { userIds, orgs };
}

/** What the purge would delete, table by table. */
export async function countTargetRows(prisma: PrismaClient, userIds: Ids, orgIds: Ids) {
  return {
    event: toCount(
      await prisma.$queryRaw`
      select count(*) as n from event e join match m on m.id = e."matchId"
      where m."organizationId" = any(${orgIds}::uuid[])`,
    ),
    match_lineup: toCount(
      await prisma.$queryRaw`
      select count(*) as n from match_lineup l join match m on m.id = l."matchId"
      where m."organizationId" = any(${orgIds}::uuid[])`,
    ),
    match: toCount(
      await prisma.$queryRaw`
      select count(*) as n from match where "organizationId" = any(${orgIds}::uuid[])`,
    ),
    roster_entry: toCount(
      await prisma.$queryRaw`
      select count(*) as n from roster_entry r join team t on t.id = r."teamId"
      where t."organizationId" = any(${orgIds}::uuid[])`,
    ),
    player: toCount(
      await prisma.$queryRaw`
      select count(*) as n from player where "organizationId" = any(${orgIds}::uuid[])`,
    ),
    team: toCount(
      await prisma.$queryRaw`
      select count(*) as n from team where "organizationId" = any(${orgIds}::uuid[])`,
    ),
    competition: toCount(
      await prisma.$queryRaw`
      select count(*) as n from competition where "organizationId" = any(${orgIds}::uuid[])`,
    ),
    organization: orgIds.length,
    'auth.users': userIds.length,
  };
}

/**
 * Rows outside the targets that the purge would delete, blank or trip over.
 * Any non-zero count means the run must stop: the purge never reaches into an
 * org it keeps.
 */
export async function findBlockers(prisma: PrismaClient, userIds: Ids, orgIds: Ids) {
  return {
    // Rows a target user created in a kept org: deleting the user hits RESTRICT.
    createdByTarget: toCount(
      await prisma.$queryRaw`
      select (
        (select count(*) from team where "createdById" = any(${userIds}::uuid[]) and "organizationId" <> all(${orgIds}::uuid[]))
        + (select count(*) from player where "createdById" = any(${userIds}::uuid[]) and "organizationId" <> all(${orgIds}::uuid[]))
        + (select count(*) from match where "createdById" = any(${userIds}::uuid[]) and "organizationId" <> all(${orgIds}::uuid[]))
        + (select count(*) from competition where "createdById" = any(${userIds}::uuid[]) and "organizationId" <> all(${orgIds}::uuid[]))
        + (select count(*) from event e join match m on m.id = e."matchId"
           where e."recordedById" = any(${userIds}::uuid[]) and m."organizationId" <> all(${orgIds}::uuid[]))
      ) as n`,
    ),
    // event.voidedById is SET NULL: the kept event would lose who voided it.
    voidedByTarget: toCount(
      await prisma.$queryRaw`
      select count(*) as n from event e join match m on m.id = e."matchId"
      where e."voidedById" = any(${userIds}::uuid[]) and m."organizationId" <> all(${orgIds}::uuid[])`,
    ),
    // event.playerId is SET NULL: the kept event would lose its player.
    eventsNamingPurgedPlayer: toCount(
      await prisma.$queryRaw`
      select count(*) as n from event e
        join match m on m.id = e."matchId"
        join player p on p.id = e."playerId"
      where p."organizationId" = any(${orgIds}::uuid[]) and m."organizationId" <> all(${orgIds}::uuid[])`,
    ),
    // roster_entry.playerId cascades: the kept team would lose the entry.
    rosterEntriesNamingPurgedPlayer: toCount(
      await prisma.$queryRaw`
      select count(*) as n from roster_entry r
        join team t on t.id = r."teamId"
        join player p on p.id = r."playerId"
      where p."organizationId" = any(${orgIds}::uuid[]) and t."organizationId" <> all(${orgIds}::uuid[])`,
    ),
    // match_lineup.playerId cascades: the kept match would lose the entry.
    lineupsNamingPurgedPlayer: toCount(
      await prisma.$queryRaw`
      select count(*) as n from match_lineup l
        join match m on m.id = l."matchId"
        join player p on p.id = l."playerId"
      where p."organizationId" = any(${orgIds}::uuid[]) and m."organizationId" <> all(${orgIds}::uuid[])`,
    ),
    // match.competitionId is SET NULL: the kept match would drop out of it.
    matchesInPurgedCompetition: toCount(
      await prisma.$queryRaw`
      select count(*) as n from match m join competition c on c.id = m."competitionId"
      where c."organizationId" = any(${orgIds}::uuid[]) and m."organizationId" <> all(${orgIds}::uuid[])`,
    ),
    // match.homeTeamId/awayTeamId are RESTRICT: deleting the team would fail.
    matchesAgainstPurgedTeam: toCount(
      await prisma.$queryRaw`
      select count(*) as n from match m
      where m."organizationId" <> all(${orgIds}::uuid[])
        and exists (
          select 1 from team t
          where t.id in (m."homeTeamId", m."awayTeamId") and t."organizationId" = any(${orgIds}::uuid[])
        )`,
    ),
  };
}

/** Deletes the targets' rows, children before parents, then the users, in one transaction. */
export async function purge(prisma: PrismaClient, userIds: Ids, orgIds: Ids) {
  return prisma.$transaction(
    async (tx) => ({
      event: await tx.$executeRaw`
        delete from event where "matchId" in
          (select id from match where "organizationId" = any(${orgIds}::uuid[]))`,
      match_lineup: await tx.$executeRaw`
        delete from match_lineup where "matchId" in
          (select id from match where "organizationId" = any(${orgIds}::uuid[]))`,
      match: await tx.$executeRaw`
        delete from match where "organizationId" = any(${orgIds}::uuid[])`,
      roster_entry: await tx.$executeRaw`
        delete from roster_entry where "teamId" in
          (select id from team where "organizationId" = any(${orgIds}::uuid[]))`,
      player: await tx.$executeRaw`
        delete from player where "organizationId" = any(${orgIds}::uuid[])`,
      team: await tx.$executeRaw`
        delete from team where "organizationId" = any(${orgIds}::uuid[])`,
      competition: await tx.$executeRaw`
        delete from competition where "organizationId" = any(${orgIds}::uuid[])`,
      // Memberships and invites cascade with their org.
      organization: await tx.$executeRaw`
        delete from organization where id = any(${orgIds}::uuid[])`,
      // Profiles cascade with their auth user.
      'auth.users': await tx.$executeRaw`
        delete from auth.users where id = any(${userIds}::uuid[])`,
    }),
    { timeout: 120_000, maxWait: 20_000 },
  );
}

export { toCount };
