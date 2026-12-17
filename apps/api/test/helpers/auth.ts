import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { PrismaClient } from '@prisma/client';

const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { autoRefreshToken: false, persistSession: false },
});

/**
 * The hosted auth admin API can return transient errors — including sustained ~50%
 * failure when one auth replica has a stale key cache after signing-key changes
 * (observed live: "unrecognized JWT kid <nil> for algorithm ES256"). Retry with
 * backoff + jitter so integration runs stay stable while the platform misbehaves.
 */
async function withRetry<T>(fn: () => Promise<T>, attempts = 6): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastError = e;
      await new Promise((r) => setTimeout(r, 300 * (i + 1) + Math.random() * 300));
    }
  }
  throw lastError;
}

/**
 * Open Prisma's connection with the same backoff `createTestUser` gets.
 *
 * The first connect against the shared pooler is the other flaky step in these
 * suites — it has failed here with P1001 while the project was waking or the
 * pooler was saturated. It matters more than a flaky assertion would: vitest's
 * `retry` covers test bodies, NOT hooks, so one blip in `beforeAll` fails the
 * whole file and reports every test in it as skipped.
 */
export async function connectWithRetry(prisma: { $connect: () => Promise<void> }): Promise<void> {
  await withRetry(() => prisma.$connect());
}

/** Creates a confirmed Supabase auth user; the DB trigger creates its profile. */
export async function createTestUser(): Promise<string> {
  return withRetry(async () => {
    const email = `test-${randomUUID()}@bleachers.test`;
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    return data.user.id;
  });
}

/**
 * Best-effort cleanup. deleteUser fails for any test user that created data:
 * team, player, match, competition and event reference profiles with RESTRICT.
 * That failure was once mistaken for a platform outage. Assertions live in
 * tests; leftover `*@bleachers.test` users and their orgs are hygiene, removed
 * by `scripts/purge-test-data.ts` at the end of CI's e2e job once they're over
 * an hour old — so never throw from here.
 */
export async function deleteTestUser(id: string): Promise<void> {
  if (!id) return;
  try {
    await withRetry(async () => {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw error;
    });
  } catch (e) {
    console.warn(
      `deleteTestUser: could not delete ${id} (it likely created data) — leaving it for purge-test-data.`,
      e instanceof Error ? e.message : e,
    );
  }
}

const prismaForHelpers = new PrismaClient();

/** The personal org auto-created for a test user by the signup trigger. */
export async function getPersonalOrg(userId: string): Promise<string> {
  const m = await prismaForHelpers.orgMembership.findFirst({
    where: { userId, org: { isPersonal: true } },
    select: { orgId: true },
  });
  if (!m) throw new Error(`No personal org for user ${userId} — signup trigger broken?`);
  return m.orgId;
}
