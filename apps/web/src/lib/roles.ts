import type { OrgRole } from '@bleachers/types';

/**
 * Owners and scorers change a club's records; viewers only read them. A null role means
 * `/api/me` hasn't landed yet, and no edit is offered until it has.
 */
export function canEditAs(role: OrgRole | null): boolean {
  return role === 'OWNER' || role === 'SCORER';
}

/** Only an owner deletes a match: it takes everything recorded in it, and can't be undone. */
export function canDeleteMatchAs(role: OrgRole | null): boolean {
  return role === 'OWNER';
}
