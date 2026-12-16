import { describe, expect, it } from 'vitest';
import { POOL_SIZE, withPoolCap } from '../src/prisma/pool.js';

const base = 'postgresql://user.ref:p%40ss@pooler.example.com:5432/postgres';

describe('withPoolCap', () => {
  it('caps a URL without a query string', () => {
    expect(withPoolCap(base)).toBe(`${base}?connection_limit=${POOL_SIZE}`);
  });

  it('appends the cap to an existing query string', () => {
    expect(withPoolCap(`${base}?sslmode=require`)).toBe(
      `${base}?sslmode=require&connection_limit=${POOL_SIZE}`,
    );
  });

  it('leaves a URL that sets its own limit alone', () => {
    const own = `${base}?sslmode=require&connection_limit=12`;
    expect(withPoolCap(own)).toBe(own);
  });

  it('passes a missing URL through for Prisma to report', () => {
    expect(withPoolCap(undefined)).toBeUndefined();
    expect(withPoolCap('')).toBe('');
  });

  it('keeps the cap well under the Free session pooler size of 15', () => {
    // Prod, a deploy's overlapping replacement, CI and the keep-alive share 15.
    expect(POOL_SIZE).toBeLessThanOrEqual(5);
  });
});
