/**
 * Prints a 6-digit sign-in code for local development, so you needn't read the
 * email. Ask for a code on http://localhost:3000/login first: the code field
 * only appears once Supabase accepts that request, and its built-in mailer
 * sends only to the project team's addresses, a few an hour. Then run this and
 * enter its code, which replaces the emailed one.
 *
 *   pnpm --filter @bleachers/api exec tsx scripts/dev-sign-in-code.ts <email>
 *
 * Reads apps/api/.env and refuses to run against the production project.
 */
import 'dotenv/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isProductionProject } from './lib/guards.js';

const PAGE_SIZE = 1000;

/**
 * generateLink creates the account when the email is unknown, even with
 * sign-ups off, so a typo would leave a stray user and personal org behind.
 */
async function userExists(admin: SupabaseClient, email: string): Promise<boolean> {
  const wanted = email.toLowerCase();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) throw error;
    if (data.users.some((u) => u.email?.toLowerCase() === wanted)) return true;
    if (data.users.length < PAGE_SIZE) return false;
  }
}

async function main(): Promise<void> {
  const email = process.argv[2];
  if (!email) {
    console.error('Usage: tsx scripts/dev-sign-in-code.ts <email>');
    process.exit(1);
  }

  const url = process.env.SUPABASE_URL ?? '';
  if (isProductionProject(url)) {
    console.error('Refusing: SUPABASE_URL points at the production project. Use bleachers-test.');
    process.exit(1);
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in apps/api/.env.');
    process.exit(1);
  }

  const admin = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  if (!(await userExists(admin, email))) {
    console.error(
      `No account for ${email} on this project, and this helper won't create one. ` +
        'Check the spelling, or add the user in the Supabase dashboard first.',
    );
    process.exit(1);
  }
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (error) {
    console.error(`Could not create a code for ${email}: ${error.message}`);
    process.exit(1);
  }
  console.log(data.properties.email_otp);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
