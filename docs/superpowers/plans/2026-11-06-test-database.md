# Test Database Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move CI and local development off the production Supabase project onto a separate `bleachers-test` project, then clear the test data CI has already left in production.

**Architecture:** A second hosted Supabase project mirrors production's auth, pooler and JWKS setup. CI reads `TEST_*` GitHub secrets, the keep-alive pings both databases, and a dry-run-by-default purge script removes CI test data: from the test project after every e2e run, and once from production. Railway and Vercel are untouched and stay on production.

**Tech Stack:** Supabase (hosted, Free plan), Prisma 6, NestJS, GitHub Actions, `tsx` scripts, Vitest.

**Spec:** No separate spec. The requirement is the environment-separation item in `docs/audits/sofascore-blend-audit.md` §5. The facts below were established on 2026-11-06 by reading the code and querying production read-only.

## Verified facts this plan is built on

- **Production is mostly CI junk.** It has 152 `auth.users`, 149 of them `@bleachers.test`, and 859 organizations, 707 of them with zero members. Every one of the 149 test users owns rows it created.
- **Test users can never be deleted today.** `profiles → auth.users` is `CASCADE`, but `team`, `player`, `match`, `competition` and `event.recordedById` reference `profiles` with `RESTRICT`. So `admin.deleteUser` fails for any test user that created data. The "platform outage" blamed in `apps/api/test/helpers/auth.ts`, `apps/web/tests-e2e/setup/global-teardown.ts` and `.superpowers/sdd/progress.md` was this foreign key all along.
- **Organization children don't cascade.** `team`, `player`, `match` and `competition → organization` are `NO ACTION`, while `org_membership` and `org_invite → organization` are `CASCADE`.
- **Columns are camelCase** (`"orgId"`, `"userId"`, `"createdById"`), and the tables are the `@@map` names: `match`, `team`, `player`, `roster_entry`, `match_lineup`, `event`, `competition`, `organization`, `org_membership`, `org_invite` and `profiles`.
- **What CI uses from Supabase:**
  - the database, via `DATABASE_URL` and `DIRECT_URL` (both the session pooler on :5432);
  - the auth admin API (`createUser`, `generateLink`, `verifyOtp`);
  - JWKS verification in `apps/api/src/auth/supabase-jwt.ts`, which uses jose with no algorithm pinned.

  It does **not** use the waitlist edge function (`auth.spec.ts` deliberately never submits), outbound email, or the Data API.

- The "unknown address is refused" e2e test is enforced by `shouldCreateUser: false` in `apps/web/src/app/login/page.tsx`. It does not depend on a project setting.
- The `media` storage bucket is created on first upload by `MediaService.ensureBucket()`, so it needs no setup.
- The seed (`apps/api/prisma/seed.ts`) is idempotent, uses fixed UUIDs (seeded match `20000000-0000-4000-8000-000000000001`), and takes its user email from `SEED_USER_EMAIL` (default: the owner's address).
- The production keep-alive (`.github/workflows/keep-alive.yml`) uses `secrets.DATABASE_URL` and the seeded match on production. **Repointing `DATABASE_URL` without changing it would let production pause again.**
- **Supabase facts as of 2026-11-06:**
  - A Free account may have 2 active projects across every org where you are Owner or Admin. Paused projects don't count.
  - Free projects pause after 1 week of inactivity.
  - New Free projects on the default SMTP cannot customise auth email templates.
  - A new project may lack an asymmetric signing key or `sb_publishable_`/`sb_secret_` keys until they're created in the dashboard.
- `.gitignore` covers `.env.*.local`, so `apps/api/.env.prod.local` stays untracked.

## Global Constraints

- Commit messages: no `Co-Authored-By` trailer, no generated-with footer.
- Do not push without the user's go-ahead.
- Run `pnpm format:check` from the repo root before every commit, and read its exit code directly.
- No schema migration. No DB-backed tests: new logic is tested as pure functions.
- Never print a connection string or key. Read values from env files only.
- Do not modify `railway.json` or the Railway and Vercel environments. Production runtime config is out of scope.
- The production project ref is `gxeanzjjbmfxsvzoxtak`. Any script that writes must refuse a URL containing it unless given `--allow-production`.

## Review Focus

1. **Two CI runs at once** (a PR and main): the purge in one must not delete users the other is still using. Purge only users created more than `--older-than-minutes` ago (default 60). The test is in Task 3.
2. **The purge touching a real user or a real org:** target only `@bleachers.test` users, and orgs whose members are all targets or which have no members. The script keeps and reports everyone else. A test user who created rows inside a real org makes the transaction fail; nothing is deleted. Verified in Tasks 3 and 5.
3. **Production seed data disappearing** would break the keep-alive's API check. It's owned by the real seed user, so it's never targeted. Task 5 asserts the match still returns 200.
4. **The test project pausing after a quiet week** would break CI. The keep-alive pings `TEST_DATABASE_URL` too (Task 4).
5. **A new project with no public signing key** means every API call returns 401. Task 2 checks that `jwks.json` has a key and runs the authenticated e2e test.

---

### Task 1: Create and configure the test project (user, in the Supabase dashboard and GitHub)

No code. The executor stops here until the user confirms every box. Secret values never pass through the agent.

- [ ] **Step 1: Make room.** Check that you have fewer than 2 active Free projects across your Supabase orgs. Pause one if not.
- [ ] **Step 2: Create `bleachers-test`.**
  - Use region **West EU (Ireland), eu-west-1**, to match production.
  - Use a letters-and-digits-only database password, to avoid URL encoding.
- [ ] **Step 3: Auth.**
  - **Authentication → Sign In / Providers:** Email on, and **"Allow new users to sign up" off**, to mirror the lockdown.
  - **Email OTP length: 6**, matching `CODE_LENGTH` in the login page.
  - Google off.
- [ ] **Step 4: Signing keys.** Open **Settings → JWT Keys**. If only the legacy secret exists, click **Migrate JWT secret**, then **Rotate keys**. Then check that `https://<test-ref>.supabase.co/auth/v1/.well-known/jwks.json` lists at least one key.
- [ ] **Step 5: API keys.** In **Settings → API Keys**, create a publishable key and a secret key if they're missing.
- [ ] **Step 6: Data API.** Turn it off, to mirror production; nothing uses it.
- [ ] **Step 7: Skip** SMTP, email templates, the waitlist table and the edge function. CI never sends email, and Task 2 adds a code-printing helper for local sign-in.
- [ ] **Step 8: Keep a production env copy** for Task 5, then repoint local development:
  1. Copy `apps/api/.env` to `apps/api/.env.prod.local`.
  2. Edit `apps/api/.env`: set `DATABASE_URL` and `DIRECT_URL` to the test session pooler string (:5432), `SUPABASE_URL` to the test project URL, and `SUPABASE_SERVICE_ROLE_KEY` to the test secret key.
  3. Edit `apps/web/.env`: set `NEXT_PUBLIC_SUPABASE_URL` to the test URL and `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the test publishable key.
  4. Optionally delete the leftover Better Auth, Google and SMTP keys from `.env` and `apps/api/.env`; nothing reads them.
- [ ] **Step 9: Add the GitHub secrets.** Each command prompts for its value; paste it in. The existing secrets stay untouched until Task 5.

  ```bash
  gh secret set TEST_DATABASE_URL
  gh secret set TEST_DIRECT_URL
  gh secret set TEST_SUPABASE_URL
  gh secret set TEST_SUPABASE_SERVICE_ROLE_KEY
  gh secret set TEST_SUPABASE_ANON_KEY
  gh secret set PROD_DATABASE_URL
  ```

  `PROD_DATABASE_URL` is the production session-pooler string, from `apps/api/.env.prod.local`.

### Task 2: Bootstrap the test project and a local sign-in helper

**Files:**

- Create: `apps/api/scripts/lib/guards.ts`
- Create: `apps/api/scripts/dev-sign-in-code.ts`
- Test: `apps/api/test/script-guards.spec.ts`
- Modify: `README.md` (Quick start, steps 2–4, and the sign-in sentence), `.env.example` (header comment)

**Interfaces:**

- Produces:
  - `PROD_PROJECT_REF = 'gxeanzjjbmfxsvzoxtak'`
  - `isProductionProject(urlOrConnectionString: string): boolean`, which is true if the string contains `PROD_PROJECT_REF`.

- [ ] **Step 1: Write failing tests** in `script-guards.spec.ts`:
  - `isProductionProject` is true for `postgresql://postgres.gxeanzjjbmfxsvzoxtak:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres` and for `https://gxeanzjjbmfxsvzoxtak.supabase.co`;
  - it is false for the same shapes with `abcdefghijklmnopqrst`, and false for `''`.
- [ ] **Step 2:** Run `pnpm --filter @bleachers/api exec vitest run test/script-guards.spec.ts`. It should fail because the module isn't found.
- [ ] **Step 3: Implement** `guards.ts`. Run the test again; it should pass.
- [ ] **Step 4: Write `dev-sign-in-code.ts <email>`.**
  - It loads `dotenv/config` and exits 1 if `isProductionProject(process.env.SUPABASE_URL ?? '')`.
  - It calls `admin.auth.admin.generateLink({ type: 'magiclink', email })` and prints only `data.properties.email_otp`.
  - With no email argument, it exits 1 with a usage line.
- [ ] **Step 5: Bootstrap** the test project. These read `apps/api/.env`, which now points at test:
  1. `pnpm db:migrate`: expect 5 migrations applied.
  2. `pnpm db:seed`: expect success, run it twice, and confirm it's idempotent.
  3. `curl -s https://<test-ref>.supabase.co/auth/v1/.well-known/jwks.json`: expect at least one key.
  4. `pnpm --filter @bleachers/api exec tsx scripts/dev-sign-in-code.ts <your email>`: expect a 6-digit code.
  5. The same command with `SUPABASE_URL` set to the production URL: expect exit 1.
- [ ] **Step 6: Prove it end to end against the test project.**
  1. Run `pnpm --filter @bleachers/api test`: all pass.
  2. Start the `stack` launch config and run `pnpm --filter @bleachers/web exec playwright test`: all pass, including the authenticated `wizard` project.
  3. Sign in at `http://localhost:3000` with the seed email and the code from the helper.
- [ ] **Step 7: Docs.**
  - README Quick start: local development uses `bleachers-test`, never production. Sign in with `dev-sign-in-code.ts` instead of email.
  - `.env.example` header: the same warning.
- [ ] **Step 8:** Run `pnpm format:check`, then commit with the message `chore(dev): local sign-in code helper and a test-project bootstrap`.

### Task 3: Purge script for CI test data

**Files:**

- Modify: `apps/api/scripts/lib/guards.ts`, adding `parsePurgeArgs`
- Create: `apps/api/scripts/purge-test-data.ts`
- Delete: `apps/api/scripts/cleanup-test-users.ts`. It's superseded, since `deleteUser` alone can never succeed.
- Modify: comments in `apps/api/test/helpers/auth.ts` (`deleteTestUser`) and `apps/web/tests-e2e/setup/global-teardown.ts`. Replace "platform outage" with the RESTRICT-foreign-key cause and point at the purge script. Their behaviour stays best-effort.
- Test: `apps/api/test/script-guards.spec.ts`

**Interfaces:**

- Consumes: `isProductionProject` (Task 2).
- Produces: `parsePurgeArgs(argv: string[]): { apply: boolean; olderThanMinutes: number; allowProduction: boolean }`. The defaults are `false`, `60` and `false`. It throws on a non-integer or negative `--older-than-minutes=`.
- Produces: the CLI `tsx scripts/purge-test-data.ts [--apply] [--older-than-minutes=N] [--allow-production]`. Task 4's CI step and Task 5 both use it.

- [ ] **Step 1: Write failing tests** for `parsePurgeArgs`:
  - `[]` gives `{apply:false, olderThanMinutes:60, allowProduction:false}`;
  - `['--apply','--older-than-minutes=0','--allow-production']` gives `{true, 0, true}`;
  - `--older-than-minutes=-5` throws, and `--older-than-minutes=abc` throws.

  Run them and watch them fail, then implement and watch them pass.

- [ ] **Step 2: Write `purge-test-data.ts`.** It loads `dotenv/config`; `tsx --env-file=` values take precedence because dotenv never overrides. Then:
  1. Exit 1 if `isProductionProject(DATABASE_URL)` and there's no `--allow-production`.
  2. **Target users:** `auth.users` with an email ending `@bleachers.test` and `created_at < now() - olderThanMinutes`.
  3. **Target orgs:** orgs with no members, plus orgs whose every member is a target user.
  4. Print the counts per table that would be deleted, plus the number of users kept. With no `--apply`, stop there.
  5. With `--apply`, delete inside a single `prisma.$transaction`, in this order:
     - `event` whose match is in a target org (only there: an event a test user recorded in a real org stays, and its `RESTRICT` aborts the run below);
     - `match_lineup` whose match is in a target org;
     - `match` in target orgs;
     - `roster_entry` whose team is in a target org;
     - `player`, `team` and `competition` in target orgs;
     - `organization` targets (memberships and invites cascade);
     - `auth.users` targets (profiles cascade).

     If a target user created rows in a non-target org, `RESTRICT` aborts the transaction. Report that and exit 1; never widen the delete.

  6. Print the deleted counts.
- [ ] **Step 3: Verify on the test project.**
  1. The integration tests in Task 2 left undeletable test users there.
  2. A dry-run should report more than 0 target users and exactly 1 kept user (the seed user).
  3. Run with `--apply --older-than-minutes=0`.
  4. A second dry-run should report 0 of everything.
  5. The seed match should still exist: `GET /api/public/matches/20000000-0000-4000-8000-000000000001` on the local API returns 200.
- [ ] **Step 4:** Check the default 60-minute window. Create fresh leftovers with `pnpm --filter @bleachers/api exec vitest run test/orgs.integration.spec.ts`, then dry-run with no flags: expect 0 target users, because they're too new.
- [ ] **Step 5:** Run `pnpm format:check`, then commit with the message `feat(scripts): purge CI test data in foreign-key order, dry-run by default`.

### Task 4: Point CI and the keep-alive at the right projects

**Files:**

- Modify: `.github/workflows/ci.yml`:
  - Change the header comment.
  - Map the workflow env to the test secrets: `DATABASE_URL: ${{ secrets.TEST_DATABASE_URL }}`, `DIRECT_URL` → `TEST_DIRECT_URL`, `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL` → `TEST_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` → `TEST_SUPABASE_SERVICE_ROLE_KEY`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY` → `TEST_SUPABASE_ANON_KEY`.
  - Add a final `e2e` step, `Purge old test data`, with `if: always()` running `pnpm --filter @bleachers/api exec tsx scripts/purge-test-data.ts --apply`.
- Modify: `.github/workflows/keep-alive.yml`:
  - The database step reads `secrets.PROD_DATABASE_URL`.
  - Add a step `Query the test database` with `if: always()`, the same `psql` command, and `secrets.TEST_DATABASE_URL`.
  - The header comment mentions both projects.

**Interfaces:** consumes the Task 1 secrets and the Task 3 CLI.

- [ ] **Step 1:** Make the edits. Validate both files with `python -c "import yaml; yaml.safe_load(open(p))"`.
- [ ] **Step 2: Record production counts** before pushing, read-only: total `auth.users` and `@bleachers.test` users.
- [ ] **Step 3:** Run `pnpm format:check` and commit with the message `ci: run tests against the test project; keep-alive covers both`. **Ask the user before pushing.**
- [ ] **Step 4: After the push:**
  - CI is green.
  - The production counts from Step 2 are **unchanged**.
  - The test project has new `@bleachers.test` users from this run.

  Together those prove CI no longer writes to production.

- [ ] **Step 5:** Run `gh workflow run keep-alive.yml` and check that all three steps pass: the production database, the test database and the live API.

### Task 5: One-time production cleanup, then retire the old secrets

Precondition: Task 4 is pushed and green, so no new test data reaches production.

- [ ] **Step 1: Dry-run against production.**

  ```bash
  pnpm --filter @bleachers/api exec tsx --env-file=.env.prod.local scripts/purge-test-data.ts --allow-production --older-than-minutes=0
  ```

  Expect about 149 target users, about 856 target orgs, and 3 kept users. **Show the user the output and wait for an explicit yes.**

- [ ] **Step 2: Apply** with the same command plus `--apply`. Then:
  - a repeat dry-run reports 0;
  - `GET https://bleachers-production.up.railway.app/api/public/matches/20000000-0000-4000-8000-000000000001` returns 200;
  - a manual keep-alive run is green.
- [ ] **Step 3 (user):** Delete the old secrets:

  ```bash
  gh secret delete DATABASE_URL
  gh secret delete DIRECT_URL
  gh secret delete SUPABASE_URL
  gh secret delete SUPABASE_SERVICE_ROLE_KEY
  gh secret delete NEXT_PUBLIC_SUPABASE_URL
  gh secret delete NEXT_PUBLIC_SUPABASE_ANON_KEY
  ```

  Then delete `apps/api/.env.prod.local`. After that, CI holds no production key except the keep-alive's database URL.

- [ ] **Step 4:** Update the stale notes in `.superpowers/sdd/progress.md` about the "platform deleteUser outage". Point them at this plan and commit with the message `docs: the deleteUser "outage" was a RESTRICT foreign key`.
