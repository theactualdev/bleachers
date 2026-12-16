/**
 * Connections one API process may hold. Prisma's default is cores×2+1, and
 * on Railway that let the production API keep all 15 of the Supabase Free
 * session pooler's slots for weeks (2026-11-26 onward), locking out
 * `prisma migrate deploy`, CI and the keep-alive while the API kept serving.
 * Five leaves room for a deploy's replacement container, CI and the
 * keep-alive; Prisma queues queries beyond it for up to `pool_timeout`.
 */
export const POOL_SIZE = 5;

/** Adds `connection_limit=POOL_SIZE` unless the URL already sets a limit. */
export function withPoolCap(url: string | undefined): string | undefined {
  if (!url || /[?&]connection_limit=/.test(url)) return url;
  // String append, not URL re-serialization, so the password's encoding survives.
  return `${url}${url.includes('?') ? '&' : '?'}connection_limit=${POOL_SIZE}`;
}
