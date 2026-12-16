import { describe, expect, it } from 'vitest';
import { PROD_PROJECT_REF, isProductionProject } from '../scripts/lib/guards.js';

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

  it('passes an empty value', () => {
    expect(isProductionProject('')).toBe(false);
  });

  it('pins the production ref', () => {
    expect(PROD_PROJECT_REF).toBe('gxeanzjjbmfxsvzoxtak');
  });
});
