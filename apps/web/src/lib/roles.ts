import type { OrgRole } from '@bleachers/types';

/**
 * Owners and scorers change a club's records; viewers only read them. A null role means
 * `/api/me` hasn't landed yet, and no edit is offered until it has.
 */
export function canEditAs(role: OrgRole | null): boolean {
  return role === 'OWNER' || role === 'SCORER';
}
