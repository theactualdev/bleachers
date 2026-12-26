import type { OrgRole } from '@bleachers/types';

/** Every role, most able first, as a `Select`'s options. */
export const ROLE_OPTIONS: { value: OrgRole; label: string }[] = [
  { value: 'OWNER', label: 'Owner' },
  { value: 'SCORER', label: 'Scorer' },
  { value: 'VIEWER', label: 'Viewer' },
];

export const roleLabel = (role: OrgRole) => ROLE_OPTIONS.find((o) => o.value === role)!.label;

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
