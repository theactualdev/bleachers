import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type APIRequestContext, expect, request } from '@playwright/test';

/**
 * Straight-to-the-API setup for specs in the `editing` project, signed in by default as that
 * project's fresh user (see `setup/auth.setup.ts`), who owns their personal club.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const EDITOR_STATE = path.resolve(__dirname, '../.auth/editor.json');
/** Another fresh user, with nothing but their own club until a spec invites them into another. */
export const VIEWER_STATE = path.resolve(__dirname, '../.auth/viewer.json');
/** The settings spec's own fresh user, who starts a new club for each test. */
export const OWNER_STATE = path.resolve(__dirname, '../.auth/owner.json');
const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export interface RosterRow {
  playerId: string;
  jerseyNumber: string | null;
  player: { id: string; name: string };
}

/** A signed-in user's access token, from the storageState the setup project wrote. */
function accessToken(stateFile: string): string {
  const state = JSON.parse(fs.readFileSync(stateFile, 'utf-8')) as {
    origins: { localStorage: { name: string; value: string }[] }[];
  };
  const entry = state.origins[0]!.localStorage.find((e) => e.name.endsWith('-auth-token'))!;
  return (JSON.parse(entry.value) as { access_token: string }).access_token;
}

export async function clubApi(stateFile = EDITOR_STATE) {
  const ctx = await request.newContext({
    baseURL: API,
    extraHTTPHeaders: { Authorization: `Bearer ${accessToken(stateFile)}` },
  });
  // The first request for a brand-new user can land while the database is waking up: retry it.
  let orgId = '';
  await expect(async () => {
    const res = await ctx.get('/api/me');
    expect(res.ok()).toBe(true);
    const me = (await res.json()) as { memberships: { orgId: string }[] };
    orgId = me.memberships[0]!.orgId;
  }).toPass({ timeout: 30_000 });
  return { ctx, orgId };
}

export async function send<T>(
  api: { ctx: APIRequestContext; orgId: string },
  method: 'get' | 'post' | 'patch' | 'delete',
  url: string,
  data?: unknown,
): Promise<T> {
  const res = await api.ctx[method](url, { data, headers: { 'X-Organization-Id': api.orgId } });
  expect(res.ok(), `${method.toUpperCase()} ${url} → ${res.status()}`).toBe(true);
  return (res.status() === 204 ? undefined : await res.json()) as T;
}

export async function registerTeam(
  name: string,
  players: { name: string; jerseyNumber?: string }[],
) {
  const api = await clubApi();
  const { team, roster } = await send<{ team: { id: string }; roster: RosterRow[] }>(
    api,
    'post',
    '/api/teams/register',
    { name, colors: { primary: '#1E90FF' }, players },
  );
  return { api, team, roster };
}
