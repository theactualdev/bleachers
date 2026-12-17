import { describe, expect, it } from 'vitest';
import { PROD_PROJECT_REF, isProductionProject, parsePurgeArgs } from '../scripts/lib/guards.js';

const OTHER_REF = 'abcdefghijklmnopqrst';
const pooler = (ref: string) =>
  `postgresql://postgres.${ref}:x@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
const projectUrl = (ref: string) => `https://${ref}.supabase.co`;

describe('isProductionProject', () => {
  it("recognises production's pooler connection string", () => {
    expect(isProductionProject(pooler(PROD_PROJECT_REF))).toBe(true);
  });

  it("recognises production's project URL", () => {
    expect(isProductionProject(projectUrl(PROD_PROJECT_REF))).toBe(true);
  });

  it("passes another project's connection string and URL", () => {
    expect(isProductionProject(pooler(OTHER_REF))).toBe(false);
    expect(isProductionProject(projectUrl(OTHER_REF))).toBe(false);
  });

  it('recognises production whatever the letter case, since hosts are case-insensitive', () => {
    expect(isProductionProject(projectUrl(PROD_PROJECT_REF).toUpperCase())).toBe(true);
    expect(isProductionProject(pooler(PROD_PROJECT_REF.toUpperCase()))).toBe(true);
  });

  it('passes an empty value', () => {
    expect(isProductionProject('')).toBe(false);
  });

  it('pins the production ref', () => {
    expect(PROD_PROJECT_REF).toBe('gxeanzjjbmfxsvzoxtak');
  });
});

describe('parsePurgeArgs', () => {
  it('defaults to a dry run of users older than an hour, refusing production', () => {
    expect(parsePurgeArgs([])).toEqual({
      apply: false,
      olderThanMinutes: 60,
      allowProduction: false,
    });
  });

  it('reads every flag', () => {
    expect(parsePurgeArgs(['--apply', '--older-than-minutes=0', '--allow-production'])).toEqual({
      apply: true,
      olderThanMinutes: 0,
      allowProduction: true,
    });
  });

  it('rejects a negative age', () => {
    expect(() => parsePurgeArgs(['--older-than-minutes=-5'])).toThrow();
  });

  it('rejects an age that is not a whole number', () => {
    expect(() => parsePurgeArgs(['--older-than-minutes=abc'])).toThrow();
    expect(() => parsePurgeArgs(['--older-than-minutes=1.5'])).toThrow();
    expect(() => parsePurgeArgs(['--older-than-minutes='])).toThrow();
  });

  it('rejects a flag it does not know, so a typo never runs a purge with defaults', () => {
    expect(() => parsePurgeArgs(['--aply'])).toThrow();
  });
});
