import { describe, expect, it } from 'vitest';
import { canDeleteMatchAs, canEditAs } from './roles';

describe('canEditAs', () => {
  it('lets owners and scorers change records', () => {
    expect(canEditAs('OWNER')).toBe(true);
    expect(canEditAs('SCORER')).toBe(true);
  });

  it('keeps viewers read-only', () => {
    expect(canEditAs('VIEWER')).toBe(false);
  });

  it('offers no edits before the role is known', () => {
    expect(canEditAs(null)).toBe(false);
  });
});

describe('canDeleteMatchAs', () => {
  it('is for owners only: it can’t be undone', () => {
    expect(canDeleteMatchAs('OWNER')).toBe(true);
    expect(canDeleteMatchAs('SCORER')).toBe(false);
    expect(canDeleteMatchAs('VIEWER')).toBe(false);
    expect(canDeleteMatchAs(null)).toBe(false);
  });
});
