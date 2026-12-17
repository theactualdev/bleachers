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
 * the auth users (profiles cascade), all in one transaction. If that would
 * delete, blank or trip over any row in an org that is kept, the run reports
 * what and deletes nothing rather than widening the delete.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { isProductionProject, parsePurgeArgs, type PurgeArgs } from './lib/guards.js';
import { countTargetRows, findBlockers, findTargets, purge, toCount } from './lib/purge.js';

const USAGE =
  'Usage: tsx scripts/purge-test-data.ts [--apply] [--older-than-minutes=N] [--allow-production]';

const BLOCKER_LABELS: Record<keyof Awaited<ReturnType<typeof findBlockers>>, string> = {
  createdByTarget: 'rows a target user created',
  voidedByTarget: 'events a target user voided',
  eventsNamingPurgedPlayer: 'events naming a purged player',
  rosterEntriesNamingPurgedPlayer: 'roster entries naming a purged player',
  lineupsNamingPurgedPlayer: 'lineup entries naming a purged player',
  matchesInPurgedCompetition: 'matches in a purged competition',
  matchesAgainstPurgedTeam: 'matches against a purged team',
};

/** How far the run got, so a failure reports what it did and didn't change. */
let stage: 'reading' | 'deleting' | 'deleted' = 'reading';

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

    printCounts('Would delete:', await countTargetRows(prisma, userIds, orgIds));

    const blockers = Object.entries(await findBlockers(prisma, userIds, orgIds)).filter(
      ([, n]) => n > 0,
    );
    if (blockers.length > 0) {
      console.error('Blocked: the purge would change these rows in orgs that are kept:');
      for (const [key, n] of blockers) {
        console.error(`  ${BLOCKER_LABELS[key as keyof typeof BLOCKER_LABELS].padEnd(38)} ${n}`);
      }
      console.error('Nothing was deleted.');
      process.exitCode = 1;
      return;
    }
    if (!args.apply) return;

    stage = 'deleting';
    const deleted = await purge(prisma, userIds, orgIds);
    stage = 'deleted';
    printCounts('Deleted:', deleted);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  if (stage === 'reading') {
    console.error('Purge failed before deleting anything.');
  } else if (stage === 'deleting') {
    // One transaction: an error rolls it all back, unless the commit itself
    // went through and only its acknowledgement was lost.
    console.error(
      'Purge failed during the delete. It runs as one transaction, so it should have rolled back; ' +
        'run the dry run again to confirm.',
    );
  } else {
    console.error('The delete went through, then something failed afterwards.');
  }
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
