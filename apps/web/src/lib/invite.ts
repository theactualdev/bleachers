import type { InviteProblem, OrgRole } from '@bleachers/types';
import { calendarDay } from './kickoff';

/** What each role lets someone do, for whoever is choosing one. */
export const ROLE_SUMMARY: Record<OrgRole, string> = {
  OWNER: 'Owners can change anything, including who’s in the club.',
  SCORER: 'Scorers can score matches and edit teams and players.',
  VIEWER: 'Viewers can follow everything, but can’t change it.',
};

const AS_A: Record<OrgRole, string> = {
  OWNER: 'an owner',
  SCORER: 'a scorer',
  VIEWER: 'a viewer',
};

interface ExpiryOptions {
  /** For tests; left out, the phone's own. */
  timeZone?: string;
}

/** "Expires Fri 8 Jan". */
export function inviteExpiry(expiresAt: string, options: ExpiryOptions = {}): string {
  return `Expires ${calendarDay(expiresAt, options)}`;
}

/** The message an invite link is sent with. */
export function inviteMessage(
  { club, role, expiresAt }: { club: string; role: OrgRole; expiresAt: string },
  options: ExpiryOptions = {},
): string {
  return `Join ${club} on Bleachers as ${AS_A[role]}. This link expires on ${calendarDay(expiresAt, options)}.`;
}

/**
 * What to tell someone whose invite link lets nobody in. A server older than this one doesn't say
 * why, which reads as a link that doesn't work.
 */
export function inviteProblem(reason: InviteProblem | undefined): { title: string; hint: string } {
  switch (reason) {
    case 'CANCELLED':
      return {
        title: 'This invite was cancelled',
        hint: 'If you still need to join, ask whoever sent it for a new one.',
      };
    case 'EXPIRED':
      return {
        title: 'This invite has expired',
        hint: 'Invites last two weeks. Ask whoever sent it for a new one.',
      };
    default:
      return {
        title: 'This invite link doesn’t work',
        hint: 'Check you have the whole link, or ask whoever sent it for a new one.',
      };
  }
}
