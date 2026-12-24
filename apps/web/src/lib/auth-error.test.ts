import { describe, expect, it } from 'vitest';
import { readableAuthError } from './auth-error';

const OURS = 'We couldn’t send your code.';

describe('readableAuthError', () => {
  it('says it is our fault when the sign-in service fails, not the library’s "{}"', () => {
    // supabase-js turns the body of any 5xx into the text "{}".
    const error = { name: 'AuthRetryableFetchError', message: '{}', status: 500 };
    expect(readableAuthError(error, OURS)).toBe(OURS);
  });

  it('never shows an empty message', () => {
    expect(readableAuthError({ name: 'AuthUnknownError', message: '' }, OURS)).toBe(OURS);
    expect(readableAuthError({ name: 'AuthUnknownError', message: '{}' }, OURS)).toBe(OURS);
  });

  it('points at the signal when the request never got through', () => {
    const error = { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 };
    expect(readableAuthError(error, OURS)).toMatch(/check your signal/i);
  });

  it('keeps a message written for people, such as the wait between codes', () => {
    const message = 'For security purposes, you can only request this after 21 seconds.';
    expect(readableAuthError({ name: 'AuthApiError', message, status: 429 }, OURS)).toBe(message);
  });
});
