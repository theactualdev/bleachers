import type { MatchStatus } from '@bleachers/types';

/** What a shared match link says about the match: who, the score, and where it stands. */
export interface MatchSummary {
  homeName: string;
  awayName: string;
  homeScore: number;
  awayScore: number;
  status: MatchStatus;
}

const score = (m: MatchSummary) => `${m.homeName} ${m.homeScore}–${m.awayScore} ${m.awayName}`;
const fixture = (m: MatchSummary) => `${m.homeName} v ${m.awayName}`;

/**
 * One line for a link preview's title: "Harbour FC 1–1 Union Athletic · FT". Before kick-off
 * there's no score to give, only the fixture.
 */
export function matchHeadline(m: MatchSummary): string {
  switch (m.status) {
    case 'SCHEDULED':
      return fixture(m);
    case 'LIVE':
    case 'PAUSED':
      return `${score(m)} · Live`;
    case 'COMPLETED':
      return `${score(m)} · FT`;
    case 'ABANDONED':
      return `${score(m)} · Abandoned`;
  }
}

/**
 * The message a scorer sends with the link, usually to the team's parents' group. It ends where
 * the link goes, so it reads on when a messaging app puts the URL straight after it.
 */
export function matchShareText(m: MatchSummary): string {
  switch (m.status) {
    case 'SCHEDULED':
      return `${fixture(m)}. Follow it live on Bleachers:`;
    case 'LIVE':
    case 'PAUSED':
      return `${score(m)}, live now. Follow it on Bleachers:`;
    case 'COMPLETED':
      return `Full time: ${score(m)}. Goals and line-ups on Bleachers:`;
    case 'ABANDONED':
      return `${fixture(m)} was abandoned at ${m.homeScore}–${m.awayScore}.`;
  }
}

/** The line under a link preview's title: what opening the link gets you. */
export function matchPreviewDescription(m: MatchSummary): string {
  switch (m.status) {
    case 'SCHEDULED':
      return 'Follow the match live on Bleachers: goals and line-ups as they happen.';
    case 'LIVE':
    case 'PAUSED':
      return 'Live now: goals, timeline and line-ups as they happen, on Bleachers.';
    case 'COMPLETED':
      return 'Full time. Goals, timeline and line-ups on Bleachers.';
    case 'ABANDONED':
      return 'This match was abandoned. Its timeline and line-ups are on Bleachers.';
  }
}
