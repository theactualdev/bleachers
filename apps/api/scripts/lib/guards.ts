/** The production Supabase project. Scripts that write refuse it unless told otherwise. */
export const PROD_PROJECT_REF = 'gxeanzjjbmfxsvzoxtak';

/**
 * True when a project URL or connection string points at production. The ref
 * appears in both shapes: the API host (`<ref>.supabase.co`) and the pooler
 * user (`postgres.<ref>`). Hosts are case-insensitive, so the match is too.
 */
export function isProductionProject(urlOrConnectionString: string): boolean {
  return urlOrConnectionString.toLowerCase().includes(PROD_PROJECT_REF);
}

export interface PurgeArgs {
  /** Delete; without it the purge only reports what it would delete. */
  apply: boolean;
  /** Only users created at least this long ago, so a concurrent CI run keeps its own. */
  olderThanMinutes: number;
  /** Permit a production DATABASE_URL. */
  allowProduction: boolean;
}

/** Parses the purge CLI's flags. Throws on anything it does not recognise. */
export function parsePurgeArgs(argv: string[]): PurgeArgs {
  const args: PurgeArgs = { apply: false, olderThanMinutes: 60, allowProduction: false };
  for (const arg of argv) {
    if (arg === '--apply') args.apply = true;
    else if (arg === '--allow-production') args.allowProduction = true;
    else if (arg.startsWith('--older-than-minutes=')) {
      const value = arg.slice('--older-than-minutes='.length);
      if (!/^\d+$/.test(value)) {
        throw new Error(`--older-than-minutes needs a whole number of minutes, got "${value}"`);
      }
      args.olderThanMinutes = Number(value);
    } else {
      throw new Error(`Unknown argument "${arg}"`);
    }
  }
  return args;
}
