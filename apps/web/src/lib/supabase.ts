'use client';

import { createClient, type Session } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

/** The library's own default name for it, spelt out so that we can look too. */
const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

/** Browser Supabase client. Persists the session and parses magic-link/OAuth callbacks. */
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: SESSION_KEY,
  },
});

/**
 * Who is signed in on this phone, out of date or not. The library answers "nobody" when a sign-in
 * has run out (they last an hour) and there's no signal to renew it, but it only throws the stored
 * one away once the server has turned it down, or on signing out.
 */
export function storedSession(): Session | null {
  try {
    const session = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return session?.refresh_token && session.user ? session : null;
  } catch {
    return null;
  }
}

/**
 * Which social providers the project actually has configured.
 *
 * `signInWithOAuth` does not fail client-side for an unconfigured provider — it
 * redirects, and Supabase answers the authorize request with a raw JSON 400
 * ("provider is not enabled") that strands the user on a blank error page. So we
 * ask first and only offer buttons that will work.
 */
export async function fetchEnabledProviders(): Promise<Record<string, boolean>> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
    headers: { apikey: SUPABASE_ANON_KEY },
  });
  if (!res.ok) throw new Error(`Could not read auth settings (${res.status})`);
  const settings = (await res.json()) as { external?: Record<string, boolean> };
  return settings.external ?? {};
}
