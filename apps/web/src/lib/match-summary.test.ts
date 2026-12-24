import { describe, expect, it } from 'vitest';
import {
  deletionLoss,
  matchHeadline,
  matchPreviewDescription,
  matchShareText,
} from './match-summary';

const base = { homeName: 'Harbour FC', awayName: 'Union Athletic', homeScore: 1, awayScore: 1 };

describe('matchHeadline', () => {
  it('names the fixture before kick-off, with no score', () => {
    expect(matchHeadline({ ...base, homeScore: 0, awayScore: 0, status: 'SCHEDULED' })).toBe(
      'Harbour FC v Union Athletic',
    );
  });

  it('gives the score and where the match stands once it has started', () => {
    expect(matchHeadline({ ...base, status: 'LIVE' })).toBe('Harbour FC 1–1 Union Athletic · Live');
    expect(matchHeadline({ ...base, status: 'PAUSED' })).toBe(
      'Harbour FC 1–1 Union Athletic · Live',
    );
    expect(matchHeadline({ ...base, status: 'COMPLETED' })).toBe(
      'Harbour FC 1–1 Union Athletic · FT',
    );
    expect(matchHeadline({ ...base, status: 'ABANDONED' })).toBe(
      'Harbour FC 1–1 Union Athletic · Abandoned',
    );
  });
});

describe('matchShareText', () => {
  it('invites people to follow a match that has yet to finish', () => {
    expect(matchShareText({ ...base, homeScore: 0, awayScore: 0, status: 'SCHEDULED' })).toBe(
      'Harbour FC v Union Athletic. Follow it live on Bleachers:',
    );
    expect(matchShareText({ ...base, homeScore: 2, status: 'LIVE' })).toBe(
      'Harbour FC 2–1 Union Athletic, live now. Follow it on Bleachers:',
    );
  });

  it('gives the result of a finished match', () => {
    expect(matchShareText({ ...base, status: 'COMPLETED' })).toBe(
      'Full time: Harbour FC 1–1 Union Athletic. Goals and line-ups on Bleachers:',
    );
    expect(matchShareText({ ...base, status: 'ABANDONED' })).toBe(
      'Harbour FC v Union Athletic was abandoned at 1–1.',
    );
  });
});

describe('matchPreviewDescription', () => {
  it('says what opening the link gets you at each stage of the match', () => {
    expect(matchPreviewDescription({ ...base, status: 'SCHEDULED' })).toBe(
      'Follow the match live on Bleachers: goals and line-ups as they happen.',
    );
    expect(matchPreviewDescription({ ...base, status: 'LIVE' })).toBe(
      'Live now: goals, timeline and line-ups as they happen, on Bleachers.',
    );
    expect(matchPreviewDescription({ ...base, status: 'PAUSED' })).toBe(
      'Live now: goals, timeline and line-ups as they happen, on Bleachers.',
    );
    expect(matchPreviewDescription({ ...base, status: 'COMPLETED' })).toBe(
      'Full time. Goals, timeline and line-ups on Bleachers.',
    );
    expect(matchPreviewDescription({ ...base, status: 'ABANDONED' })).toBe(
      'This match was abandoned. Its timeline and line-ups are on Bleachers.',
    );
  });
});

describe('at half time', () => {
  const ht = { ...base, status: 'PAUSED' as const, halfTime: true };

  it('says half time rather than live', () => {
    expect(matchHeadline(ht)).toBe('Harbour FC 1–1 Union Athletic · HT');
    expect(matchShareText(ht)).toBe(
      'Half time: Harbour FC 1–1 Union Athletic. Follow the second half on Bleachers:',
    );
    expect(matchPreviewDescription(ht)).toBe(
      'Half time. Goals, timeline and line-ups so far, on Bleachers.',
    );
  });
});

describe('deletionLoss', () => {
  const goal = { isScoring: true, type: 'goal' };
  const card = { isScoring: false, type: 'yellow_card' };
  const other = { isScoring: false, type: 'corner' };

  it('says what goes with the match', () => {
    expect(deletionLoss([goal, goal, goal, card])).toBe(
      '3 goals and 1 card go with it, from player stats and any league table too.',
    );
    expect(deletionLoss([goal, { ...card, type: 'red_card' }, card, other])).toBe(
      '1 goal, 2 cards and 1 other event go with it, from player stats and any league table too.',
    );
    expect(deletionLoss([goal])).toBe(
      '1 goal goes with it, from player stats and any league table too.',
    );
    expect(deletionLoss([other, other])).toBe(
      '2 events go with it, from player stats and any league table too.',
    );
  });

  it('says so when nothing does', () => {
    expect(deletionLoss([])).toBe('Nothing has been recorded in it.');
  });

  it('doesn’t claim to know when the events haven’t loaded', () => {
    expect(deletionLoss(undefined)).toBe(
      'Anything recorded in it goes too, from player stats and any league table.',
    );
  });
});
