import { describe, it, expect, vi, beforeEach } from 'vitest';

const { getSession, storedSession } = vi.hoisted(() => ({
  getSession: vi.fn(),
  storedSession: vi.fn(() => null as object | null),
}));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession } }, storedSession }));

const { setMockOrgId, getMockOrgId } = vi.hoisted(() => {
  let mockOrgId: string | null = null;
  return {
    setMockOrgId: (id: string | null) => {
      mockOrgId = id;
    },
    getMockOrgId: () => mockOrgId,
  };
});
vi.mock('./org-store', () => ({
  useOrgStore: { getState: () => ({ activeOrgId: getMockOrgId() }) },
}));

import { ApiError, apiGet } from './api';

describe('api() bearer token', () => {
  beforeEach(() => {
    getSession.mockReset();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })),
    );
  });

  it('attaches the Supabase access token as a Bearer header', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'tok-123' } } });
    await apiGet('/api/me');
    const [, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-123');
  });

  it('omits the header when there is no session', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    await apiGet('/api/me');
    const [, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('attaches the active org id header when set', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 't' } } });
    setMockOrgId('11111111-1111-4111-8111-111111111111');
    await apiGet('/api/teams');
    const [, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect((init.headers as Record<string, string>)['X-Organization-Id']).toBe(
      '11111111-1111-4111-8111-111111111111',
    );
  });

  it('omits the org header when no active org', async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    setMockOrgId(null);
    await apiGet('/api/me');
    const [, init] = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect((init.headers as Record<string, string>)['X-Organization-Id']).toBeUndefined();
  });
});

describe('api() when it doesn’t work', () => {
  const answer = (status: number, body: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(body), { status })),
    );
  const failure = () => apiGet<Error>('/api/matches').catch((error: Error) => error);

  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: null } });
  });

  it.each([
    ['the API broke', 500, { statusCode: 500, message: 'Internal server error' }],
    ['the host can’t reach it', 502, { code: 502, message: 'Application failed to respond' }],
    ['the host says it’s busy', 503, { code: 503, message: 'upstream connect error' }],
  ])('says it’s our fault, in plain words: %s', async (_what, status, body) => {
    answer(status, body);
    const error = await failure();
    expect(error).toMatchObject({
      status,
      message: 'Something went wrong on our side. Try again in a moment.',
    });
    expect(error).toBeInstanceOf(ApiError);
  });

  it.each([
    [400, { statusCode: 400, message: 'Both teams must exist' }],
    [503, { statusCode: 503, message: 'We couldn’t check your sign-in just now.' }],
  ])('passes on what the API wrote for people to read (%s)', async (status, body) => {
    answer(status, body);
    expect((await failure()).message).toBe(body.message);
  });

  it('says to check the signal when no answer came', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    const error = await failure();
    expect(error.message).toBe('Couldn’t reach Bleachers. Check your signal and try again.');
    // Not an answer, so nothing waiting to be sent takes it for a no.
    expect(error).not.toBeInstanceOf(ApiError);
  });

  it('says it when a sign-in that ran out can’t be renewed, rather than asking without one', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    storedSession.mockReturnValueOnce({ refresh_token: 'still-here' });
    expect((await failure()).message).toBe(
      'Couldn’t reach Bleachers. Check your signal and try again.',
    );
    expect(fetched).not.toHaveBeenCalled();
  });

  it('says the same when the signal goes halfway through the answer', async () => {
    const cutOff = new ReadableStream({
      start: (body) => body.error(new TypeError('network error')),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(cutOff, { status: 200 })),
    );
    expect((await failure()).message).toBe(
      'Couldn’t reach Bleachers. Check your signal and try again.',
    );
  });
});
