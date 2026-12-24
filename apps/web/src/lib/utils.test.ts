import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('keeps our own text sizes beside a colour, and lets a later size win', () => {
    expect(cn('text-score', 'text-ink-1')).toBe('text-score text-ink-1');
    expect(cn('text-eyebrow uppercase', 'text-brand')).toBe('text-eyebrow uppercase text-brand');
    expect(cn('text-sm', 'text-stat')).toBe('text-stat');
    expect(cn('text-ink-3', 'text-ink-1')).toBe('text-ink-1');
  });
});
