/**
 * Deletes the data CI's test users leave behind. Dry run by default.
 *
 *   pnpm --filter @bleachers/api exec tsx scripts/purge-test-data.ts \
 *     [--apply] [--older-than-minutes=60] [--allow-production]
 *
 * Targets:
 * - users: `@bleachers.test` accounts created more than --older-than-minutes ago,
 *   so a CI run still in progress keeps its own;
 * - orgs: those with no member outside the target users, which includes
 *   memberless orgs older than the same window.
 *
 * `admin.deleteUser` alone can never remove a test user that created data:
 * team, player, match, competition and event reference profiles with RESTRICT.
 * So this deletes the targets' org data first, children before parents, then
 * the auth users (profiles cascade), all in one transaction. A target user who
 * created rows in an org that is kept blocks the run: it reports them and
 * deletes nothing rather than widening the delete.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { isProductionProject, parsePurgeArgs, type PurgeArgs } from './lib/guards.js';

const USAGE =
  'Usage: tsx scripts/purge-test-data.ts [--apply] [--older-than-minutes=N] [--allow-production]';

type Ids = string[];

/** `count(*)` comes back as a bigint; every query here aliases it `n`. */
const toCount = (rows: { n: bigint | number }[]): number => Number(rows[0]?.n ?? 0);

async function findTargets(prisma: PrismaClient, olderThanMinutes: number) {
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

async function report(prisma: PrismaClient, userIds: Ids, orgIds: Ids) {
  const inOrgs = orgIds;
  const counts = {
    event: toCount(
      await prisma.$queryRaw`
      select count(*) as n from event e join match m on m.id = e."matchId"
      where m."organizationId" = any(${inOrgs}::uuid[])`,
    ),
    match_lineup: toCount(
      await prisma.$queryRaw`
      select count(*) as n from match_lineup l join match m on m.id = l."matchId"
      where m."organizationId" = any(${inOrgs}::uuid[])`,
    ),
    match: toCount(
      await prisma.$queryRaw`
      select count(*) as n from match where "organizationId" = any(${inOrgs}::uuid[])`,
    ),
    roster_entry: toCount(
      await prisma.$queryRaw`
      select count(*) as n from roster_entry r join team t on t.id = r."teamId"
      where t."organizationId" = any(${inOrgs}::uuid[])`,
    ),
    player: toCount(
      await prisma.$queryRaw`
      select count(*) as n from player where "organizationId" = any(${inOrgs}::uuid[])`,
    ),
    team: toCount(
      await prisma.$queryRaw`
      select count(*) as n from team where "organizationId" = any(${inOrgs}::uuid[])`,
    ),
    competition: toCount(
      await prisma.$queryRaw`
      select count(*) as n from competition where "organizationId" = any(${inOrgs}::uuid[])`,
    ),
    organization: orgIds.length,
    'auth.users': userIds.length,
  };

  // Rows a target user created in a kept org. Deleting the user would hit RESTRICT.
  const blocking = toCount(
    await prisma.$queryRaw`
    select (
      (select count(*) from team where "createdById" = any(${userIds}::uuid[]) and "organizationId" <> all(${inOrgs}::uuid[]))
      + (select count(*) from player where "createdById" = any(${userIds}::uuid[]) and "organizationId" <> all(${inOrgs}::uuid[]))
      + (select count(*) from match where "createdById" = any(${userIds}::uuid[]) and "organizationId" <> all(${inOrgs}::uuid[]))
      + (select count(*) from competition where "createdById" = any(${userIds}::uuid[]) and "organizationId" <> all(${inOrgs}::uuid[]))
      + (select count(*) from event e join match m on m.id = e."matchId"
         where e."recordedById" = any(${userIds}::uuid[]) and m."organizationId" <> all(${inOrgs}::uuid[]))
    ) as n`,
  );

  return { counts, blocking };
}

async function purge(prisma: PrismaClient, userIds: Ids, orgIds: Ids) {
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

function printCounts(heading: string, counts: Record<string, number>) {
  console.log(heading);
  for (const [table, n] of Object.entries(counts)) console.log(`  ${table.padEnd(14)} ${n}`);
}

async function main(): Promise<void> {
  let args: PurgeArgs;
  try {
    args = parsePurgeArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    console.error(USAGE);
    process.exit(1);
  }

  const url = process.env.DATABASE_URL ?? '';
  if (!url) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }
  const production = isProductionProject(url);
  if (production && !args.allowProduction) {
    console.error(
      'Refusing: DATABASE_URL points at the production project. Pass --allow-production to purge it on purpose.',
    );
    process.exit(1);
  }

  console.log(
    `${production ? 'PRODUCTION' : 'Test project'} · ${args.apply ? 'APPLY' : 'dry run'} · ` +
      `@bleachers.test users created more than ${args.olderThanMinutes} min ago`,
  );

  const prisma = new PrismaClient();
  try {
    const { userIds, orgs } = await findTargets(prisma, args.olderThanMinutes);
    const orgIds = orgs.map((o) => o.id);
    const totalUsers = toCount(await prisma.$queryRaw`select count(*) as n from auth.users`);
    const tooNew = toCount(
      await prisma.$queryRaw`
      select count(*) as n from auth.users
      where lower(email) like '%@bleachers.test'
        and created_at >= now() - make_interval(mins => ${args.olderThanMinutes}::int)`,
    );

    const memberless = orgs.filter((o) => o.memberless);
    console.log(
      `Kept: ${totalUsers - userIds.length - tooNew} other users, ${tooNew} test users too new to purge`,
    );
    console.log(
      `Target orgs: ${orgs.length} (${memberless.length} memberless, ` +
        `${memberless.filter((o) => o.byKeptUser).length} of those created by a kept user)`,
    );

    const { counts, blocking } = await report(prisma, userIds, orgIds);
    printCounts(args.apply ? 'Deleting:' : 'Would delete:', counts);

    if (blocking > 0) {
      console.error(
        `Blocked: target users created ${blocking} rows in orgs that are kept. ` +
          'Deleting them would hit a RESTRICT foreign key, so nothing was deleted.',
      );
      process.exitCode = 1;
      return;
    }
    if (!args.apply) return;

    const deleted = await purge(prisma, userIds, orgIds);
    printCounts('Deleted:', deleted);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  // The deletes run in one transaction, so a failure anywhere leaves everything in place.
  console.error('Purge failed; nothing was deleted.');
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
