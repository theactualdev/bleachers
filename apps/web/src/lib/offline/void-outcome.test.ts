import { describe, expect, it, vi } from 'vitest';

// ApiError's module also builds the Supabase client, which needs env this test doesn't have.
vi.mock('../supabase', () => ({ supabase: { auth: { getSession: vi.fn() } } }));

import { ApiError, isMatchGone } from '../api';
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

// What Railway answered for weeks while the API was down, to every address.
const hostIsDown = new ApiError(404, 'Application not found');

describe('a 404 that isn’t the API’s own', () => {
  it('is no reason to throw away what a scorer recorded', () => {
    expect(isMatchGone(hostIsDown)).toBe(false);
    expect(voidOutcome(hostIsDown)).toBe('retry');
    expect(clockOutcome(hostIsDown)).toBe('retry');
  });
});

describe('isMatchGone', () => {
  it('is true only when the API says it has no such match', () => {
    expect(isMatchGone(new ApiError(404, 'Match not found'))).toBe(true);
    expect(isMatchGone(new ApiError(404, 'Event not found'))).toBe(false);
    expect(isMatchGone(new ApiError(500, 'Match not found'))).toBe(false);
    expect(isMatchGone(new TypeError('Failed to fetch'))).toBe(false);
    expect(isMatchGone(null)).toBe(false);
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
