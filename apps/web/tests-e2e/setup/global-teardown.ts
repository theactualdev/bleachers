import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

loadEnv({ path: path.resolve(__dirname, '../../../api/.env') });

// One per fresh user auth.setup.ts signs in (the wizard's, the editor's, the viewer's and the owner's).
const META_FILES = [
  'user-meta.json',
  'editor-meta.json',
  'viewer-meta.json',
  'owner-meta.json',
].map((f) => path.resolve(__dirname, '../.auth', f));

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

/** Deletes the fresh users `auth.setup.ts` created, so e2e runs don't accumulate auth users. */
export default async function globalTeardown() {
  for (const metaFile of META_FILES) await deleteTestUser(metaFile);
}

async function deleteTestUser(metaFile: string) {
  if (!fs.existsSync(metaFile)) return;
  const { id } = JSON.parse(fs.readFileSync(metaFile, 'utf-8')) as { id: string; email: string };

  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Best-effort: deleteUser fails for a test user that created data (team, player,
  // match, competition and event reference profiles with RESTRICT), and that must
  // not fail a green e2e run. apps/api/scripts/purge-test-data.ts, at the end of
  // CI's e2e job, removes leftover *@bleachers.test users over an hour old and
  // their orgs.
  try {
    await withRetry(async () => {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw error;
    });
  } catch (e) {
    console.warn(
      `e2e teardown: could not delete test user ${id} — leaving it for purge-test-data.`,
      e instanceof Error ? e.message : e,
    );
  } finally {
    fs.rmSync(metaFile, { force: true });
  }
}
