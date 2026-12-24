import type { MatchStatus, TimelineEntry } from '@bleachers/types';

/** What a shared match link says about the match: who, the score, and where it stands. */
export interface MatchSummary {
  homeName: string;
  awayName: string;
  homeScore: number;
  awayScore: number;
  status: MatchStatus;
  /** Between the halves: paused, with the first half ended and the second yet to kick off. */
  halfTime?: boolean;
}

const score = (m: MatchSummary) => `${m.homeName} ${m.homeScore}–${m.awayScore} ${m.awayName}`;
const fixture = (m: MatchSummary) => `${m.homeName} v ${m.awayName}`;

/**
 * One line for a link preview's title: "Harbour FC 1–1 Union Athletic · FT". Before kick-off
 * there's no score to give, only the fixture.
 */
export function matchHeadline(m: MatchSummary): string {
  if (m.halfTime) return `${score(m)} · HT`;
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
  if (m.halfTime) return `Half time: ${score(m)}. Follow the second half on Bleachers:`;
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
  if (m.halfTime) return 'Half time. Goals, timeline and line-ups so far, on Bleachers.';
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

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * What deleting a match takes with it: "3 goals and 1 card go with it, from player stats and any
 * league table too." Goals and cards are what people remember of a match; the rest is counted
 * together. Undefined is events that haven't loaded, which must not read as none.
 */
export function deletionLoss(
  timeline: Pick<TimelineEntry, 'isScoring' | 'type'>[] | undefined,
): string {
  if (!timeline) return 'Anything recorded in it goes too, from player stats and any league table.';
  if (timeline.length === 0) return 'Nothing has been recorded in it.';

  const goals = timeline.filter((e) => e.isScoring).length;
  const cards = timeline.filter((e) => e.type.endsWith('_card')).length;
  const rest = timeline.length - goals - cards;
  const parts = [
    ...(goals ? [count(goals, 'goal')] : []),
    ...(cards ? [count(cards, 'card')] : []),
    ...(rest ? [count(rest, goals || cards ? 'other event' : 'event')] : []),
  ];
  const what =
    parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]!;
  const verb = timeline.length === 1 ? 'goes' : 'go';
  return `${what} ${verb} with it, from player stats and any league table too.`;
}
