import postcss from 'postcss';
import tailwind from 'tailwindcss';
import { describe, expect, it } from 'vitest';
import config from '../../tailwind.config';

const cssFor = async (classes: string) => {
  const plugin = tailwind({ ...config, content: [{ raw: classes }] });
  return (await postcss([plugin]).process('@tailwind utilities', { from: undefined })).css;
};

describe('colour tints', () => {
  // Tailwind silently leaves out a tint it can't work out, so the class does nothing at all.
  it('makes every token’s tint', async () => {
    const css = await cssFor(
      'bg-brand/10 border-brand/50 ring-brand/45 bg-live/10 border-negative/30 bg-ink-3/40',
    );
    for (const made of [
      'background-color: color-mix(in srgb, var(--accent) 10%, transparent)',
      'border-color: color-mix(in srgb, var(--accent) 50%, transparent)',
      '--tw-ring-color: color-mix(in srgb, var(--accent) 45%, transparent)',
      'background-color: color-mix(in srgb, var(--live) 10%, transparent)',
      'border-color: color-mix(in srgb, var(--negative) 30%, transparent)',
      'background-color: color-mix(in srgb, var(--text-3) 40%, transparent)',
    ]) {
      expect(css).toContain(made);
    }
  });

  it('leaves full colours plain, for iPhones too old for color-mix', async () => {
    const css = await cssFor('bg-brand text-brand border-live ring-brand from-brand to-brand-2');
    expect(css).toContain('background-color: var(--accent)');
    expect(css).toContain('color: var(--accent)');
    expect(css).not.toContain('color-mix');
  });
});
