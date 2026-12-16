/**
 * Prints a 6-digit sign-in code for local development, so signing in needs no
 * email. Enter it on http://localhost:3000/login after asking for a code there.
 *
 *   pnpm --filter @bleachers/api exec tsx scripts/dev-sign-in-code.ts <email>
 *
 * Reads apps/api/.env and refuses to run against the production project.
 */
import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { isProductionProject } from './lib/guards.js';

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
