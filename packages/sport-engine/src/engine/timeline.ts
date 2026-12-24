import type { MatchSide } from '@bleachers/types';
import type { SportConfig } from '../config/schema.js';

/** What a timeline needs of an event: live events and derived timeline entries both have it. */
interface TimelineEvent {
  type: string;
  side: MatchSide;
  period: number;
  clockMs: number;
}

/** One line of a timeline: an event, with the one recorded as its follow-up (a goal's assist). */
export interface TimelineLine<T> {
  event: T;
  followUp: T | null;
}

/** The clock runs on while the scorer answers "Who assisted?". Longer than this is another play. */
const FOLLOW_UP_WITHIN_MS = 2 * 60_000;

/**
 * Pairs each follow-up with the event it followed, so a goal and its assist read as one line. They
 * are stored as separate events with nothing joining them, so an assist goes to the latest goal
 * by its side, at or shortly before its moment in the same period, that has none yet. One with no
 * such goal keeps its own line. Lines come back in the order the events were given.
 */
export function withFollowUps<T extends TimelineEvent>(
  config: SportConfig,
  events: readonly T[],
): TimelineLine<T>[] {
  // Which events each kind of follow-up can belong to: an assist, to a goal by the same side.
  const parentsOf = new Map<string, { type: string; sameSide: boolean }[]>();
  for (const { id, chains } of config.eventTypes) {
    for (const c of chains) {
      const parents = parentsOf.get(c.recordsEventType) ?? [];
      parentsOf.set(c.recordsEventType, [...parents, { type: id, sameSide: c.side === 'SAME' }]);
    }
  }

  const followUpOf = new Map<T, T>();
  const followUps = events
    .filter((e) => parentsOf.has(e.type))
    .sort((a, b) => a.period - b.period || a.clockMs - b.clockMs);
  const paired = new Set<T>();
  for (const f of followUps) {
    let parent: T | null = null;
    for (const e of events) {
      const gap = f.clockMs - e.clockMs;
      if (e.period !== f.period || gap < 0 || gap > FOLLOW_UP_WITHIN_MS) continue;
      if (e === f || followUpOf.has(e)) continue;
      const sameSide = e.side === f.side;
      const fits = parentsOf.get(f.type)?.some((p) => p.type === e.type && p.sameSide === sameSide);
      if (fits && (!parent || e.clockMs > parent.clockMs)) parent = e;
    }
    if (!parent) continue;
    followUpOf.set(parent, f);
    paired.add(f);
  }

  return events
    .filter((e) => !paired.has(e))
    .map((event) => ({ event, followUp: followUpOf.get(event) ?? null }));
}
