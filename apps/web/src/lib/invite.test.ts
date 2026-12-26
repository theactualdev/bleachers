import { describe, expect, it } from 'vitest';
import { inviteExpiry, inviteMessage, inviteProblem } from './invite';

const expiresAt = '2027-01-08T10:30:00.000Z';
const timeZone = 'Europe/London';

describe('inviteExpiry', () => {
  it('names the day', () => {
    expect(inviteExpiry(expiresAt, { timeZone })).toBe('Expires Fri 8 Jan');
  });

  it('goes by the reader’s own day', () => {
    expect(inviteExpiry('2027-01-08T23:30:00.000Z', { timeZone: 'Africa/Lagos' })).toBe(
      'Expires Sat 9 Jan',
    );
  });
});

describe('inviteMessage', () => {
  it('says which club, as what, and until when', () => {
    expect(inviteMessage({ club: 'Harbour FC', role: 'SCORER', expiresAt }, { timeZone })).toBe(
      'Join Harbour FC on Bleachers as a scorer. This link expires on Fri 8 Jan.',
    );
    expect(inviteMessage({ club: 'Harbour FC', role: 'OWNER', expiresAt }, { timeZone })).toContain(
      'as an owner.',
    );
  });

  it('names the day even when that’s today: the message may be read tomorrow', () => {
    const today = new Date().toISOString();
    expect(inviteMessage({ club: 'Harbour FC', role: 'VIEWER', expiresAt: today })).not.toMatch(
      /today/i,
    );
  });
});

describe('inviteProblem', () => {
  it('tells a cancelled invite from an expired one', () => {
    expect(inviteProblem('CANCELLED').title).toBe('This invite was cancelled');
    expect(inviteProblem('EXPIRED').title).toBe('This invite has expired');
  });

  it('still says something useful when an older server gives no reason', () => {
    expect(inviteProblem(undefined)).toEqual(inviteProblem('UNKNOWN'));
    expect(inviteProblem(undefined).title).toBe('This invite link doesn’t work');
  });
});
