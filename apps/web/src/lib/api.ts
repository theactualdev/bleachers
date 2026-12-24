import { supabase } from './supabase';
import { API_URL } from './api-url';
import { useOrgStore } from './org-store';

export { API_URL };

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Whether the API said it has no such match: an owner deleted it. It has to be the API's own
 * words. A 404 alone isn't proof: a host whose app is down answers one for every address, and
 * that's no reason to throw away what a scorer recorded.
 */
export function isMatchGone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.message === 'Match not found';
}

/**
 * Thin fetch wrapper. Attaches the Supabase access token as a Bearer header and JSON.
 * Throws ApiError on non-2xx so TanStack Query can surface errors uniformly.
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const activeOrgId = useOrgStore.getState().activeOrgId;

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(activeOrgId ? { 'X-Organization-Id': activeOrgId } : {}),
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = await res.text().catch(() => undefined);
    }
    const message = (body as { message?: string })?.message ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, message, body);
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export const apiGet = <T>(path: string) => api<T>(path);
export const apiPost = <T>(path: string, data?: unknown) =>
  api<T>(path, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) });
export const apiPatch = <T>(path: string, data?: unknown) =>
  api<T>(path, { method: 'PATCH', body: JSON.stringify(data) });
export const apiDelete = <T>(path: string) => api<T>(path, { method: 'DELETE' });
