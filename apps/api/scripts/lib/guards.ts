/** The production Supabase project. Scripts that write refuse it unless told otherwise. */
export const PROD_PROJECT_REF = 'gxeanzjjbmfxsvzoxtak';

/**
 * True when a project URL or connection string points at production. The ref
 * appears in both shapes: the API host (`<ref>.supabase.co`) and the pooler
 * user (`postgres.<ref>`).
 */
export function isProductionProject(urlOrConnectionString: string): boolean {
  return urlOrConnectionString.includes(PROD_PROJECT_REF);
}
