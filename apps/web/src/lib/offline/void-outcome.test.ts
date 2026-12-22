import { describe, expect, it, vi } from 'vitest';

// ApiError's module also builds the Supabase client, which needs env this test doesn't have.
vi.mock('../supabase', () => ({ supabase: { auth: { getSession: vi.fn() } } }));

import { ApiError } from '../api';
import { clockOutcome, voidOutcome } from './void-outcome';

describe('voidOutcome', () => {
  it('counts an event the server already voided, or no longer has, as removed', () => {
    expect(voidOutcome(new ApiError(400, 'Event is already voided'))).toBe('done');
    expect(voidOutcome(new ApiError(404, 'Event not found'))).toBe('done');
  });

  it('takes a refusal as final', () => {
    expect(
      voidOutcome(
        new ApiError(400, 'Match is not in progress — events can only be removed while it is live'),
      ),
    ).toBe('refused');
    expect(voidOutcome(new ApiError(403, 'Forbidden'))).toBe('refused');
  });

  it('tries again after a dropped connection or a server fault', () => {
    expect(voidOutcome(new TypeError('Failed to fetch'))).toBe('retry');
    expect(voidOutcome(new ApiError(500, 'Internal server error'))).toBe('retry');
    expect(voidOutcome(new ApiError(503, 'Service unavailable'))).toBe('retry');
    expect(voidOutcome(new ApiError(401, 'Unauthorized'))).toBe('retry');
  });
});

describe('clockOutcome', () => {
  it('drops a clock change the server refuses: the match moved on without it', () => {
    expect(clockOutcome(new ApiError(400, 'Cannot pause a paused match'))).toBe('refused');
    expect(clockOutcome(new ApiError(403, 'Forbidden'))).toBe('refused');
    expect(clockOutcome(new ApiError(404, 'Match not found'))).toBe('refused');
  });

  it('keeps it queued after a dropped connection or a server fault', () => {
    expect(clockOutcome(new TypeError('Failed to fetch'))).toBe('retry');
    expect(clockOutcome(new ApiError(502, 'Bad gateway'))).toBe('retry');
    expect(clockOutcome(new ApiError(401, 'Unauthorized'))).toBe('retry');
    expect(clockOutcome(new ApiError(429, 'Too many requests'))).toBe('retry');
  });
});
