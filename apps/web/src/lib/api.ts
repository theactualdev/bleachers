import { storedSession, supabase } from './supabase';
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

/** Nothing came back at all. What the browser calls that ("Failed to fetch") helps nobody. */
export class NoAnswerError extends Error {
  constructor(options?: ErrorOptions) {
    super('Couldn’t reach Bleachers. Check your signal and try again.', options);
    this.name = 'NoAnswerError';
  }
}

/**
 * What to say about an answer that wasn't a yes: the API's own words, which it writes for people to
 * read. Not when something broke, though. Then they're "Internal server error", or the host's.
 */
function whatWentWrong(status: number, body: unknown): string {
  const { message, statusCode } = (body ?? {}) as { message?: string; statusCode?: number };
  // The API says 503 itself when it can't check a sign-in. The host's own has no `statusCode`.
  if (status >= 500 && !(status === 503 && statusCode === 503)) {
    return 'Something went wrong on our side. Try again in a moment.';
  }
  return message ?? `Request failed (${status})`;
}

/**
 * Whether the API said it has no such match: an owner deleted it. It has to be the API's own
 * words. A 404 alone isn't proof: a host whose app is down answers one for every address, and
 * that's no reason to throw away what a scorer recorded.
 */
export function isMatchGone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.message === 'Match not found';
}

/** Throws ApiError for an answer that wasn't a yes, and NoAnswerError when none came. */
async function request<T>(path: string, init: RequestInit): Promise<T> {
  const noAnswer = (cause: unknown) => {
    throw new NoAnswerError({ cause });
  };
  const res = await fetch(`${API_URL}${path}`, init).catch(noAnswer);

  if (!res.ok) {
    const body: unknown = await res.json().catch(() => undefined);
    throw new ApiError(res.status, whatWentWrong(res.status, body), body);
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text().catch(noAnswer);
  return (text ? JSON.parse(text) : undefined) as T;
}

/** For the pages anyone with the link can open: says nothing about who's asking. */
export const publicGet = <T>(path: string) => request<T>(path, { cache: 'no-store' });

/**
 * Thin fetch wrapper. Attaches the Supabase access token as a Bearer header and JSON, and throws
 * as above, so TanStack Query can surface errors uniformly.
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  // Signed in, but it has run out and couldn't be renewed. Asked without it, the API would say
  // "sign in", when all that's missing is signal.
  if (!data.session && storedSession()) throw new NoAnswerError();
  const token = data.session?.access_token;
  const activeOrgId = useOrgStore.getState().activeOrgId;

  return request<T>(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(activeOrgId ? { 'X-Organization-Id': activeOrgId } : {}),
      ...(init.headers ?? {}),
    },
  });
}

export const apiGet = <T>(path: string) => api<T>(path);
export const apiPost = <T>(path: string, data?: unknown) =>
  api<T>(path, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) });
export const apiPatch = <T>(path: string, data?: unknown) =>
  api<T>(path, { method: 'PATCH', body: JSON.stringify(data) });
export const apiDelete = <T>(path: string) => api<T>(path, { method: 'DELETE' });
