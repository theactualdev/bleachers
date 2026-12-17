import { describe, expect, it } from 'vitest';
import { canEditAs } from './roles';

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
