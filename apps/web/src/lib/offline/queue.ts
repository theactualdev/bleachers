'use client';

import type { BatchUploadResult, RecordEventInput } from '@bleachers/types';
import { apiPost, isMatchGone } from '../api';
import type { QueuedClockAction } from '../match-clock';
import { getDb, type QueuedEvent, type QueuedVoid } from './db';
import { clockOutcome, type VoidOutcome, voidOutcome } from './void-outcome';

/** Add an event to the durable offline queue. Safe to call whether online or offline. */
export async function enqueueEvent(event: RecordEventInput): Promise<void> {
  const db = await getDb();
  await db.put('eventQueue', { ...event, queuedAt: Date.now(), attempts: 0 });
}

/** Remove events from the queue once the server has confirmed them. */
export async function dequeueEvents(ids: string[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction('eventQueue', 'readwrite');
  await Promise.all(ids.map((id) => tx.store.delete(id)));
  await tx.done;
}

/**
 * Forget an event that was never sent, and say whether that was all it took. One that has been
 * sent, even if the answer never came back, may be on the server and has to be removed there.
 */
export async function forgetUnsent(id: string): Promise<boolean> {
  const db = await getDb();
  const tx = db.transaction('eventQueue', 'readwrite');
  const queued = await tx.store.get(id);
  const unsent = !!queued && !queued.sent;
  if (unsent) await tx.store.delete(id);
  await tx.done;
  return unsent;
}

export async function queuedForMatch(matchId: string): Promise<QueuedEvent[]> {
  const db = await getDb();
  return db.getAllFromIndex('eventQueue', 'by-match', matchId);
}

/** Everything still waiting for the server: new events, removals and clock changes. */
export async function queueSize(): Promise<number> {
  const db = await getDb();
  return (
    (await db.count('eventQueue')) + (await db.count('voidQueue')) + (await db.count('clockQueue'))
  );
}

/**
 * Queue a clock change (kick-off, pause, half time, full time). Queued before it's sent, like a
 * removal, so pitch-side with no signal it waits here and goes once the phone reconnects.
 */
export async function enqueueClock(action: QueuedClockAction): Promise<void> {
  const db = await getDb();
  await db.put('clockQueue', action);
}

export async function queuedClockForMatch(matchId: string): Promise<QueuedClockAction[]> {
  const db = await getDb();
  return db.getAllFromIndex('clockQueue', 'by-match', matchId);
}

/**
 * Queue the removal of an event the server has, or may have. Queued before it's sent, so a dropped
 * connection (or a closed tab) can't lose it: the flush below keeps sending it until it lands.
 */
export async function enqueueVoid(matchId: string, eventId: string): Promise<void> {
  const db = await getDb();
  await db.put('voidQueue', { eventId, matchId, queuedAt: Date.now() });
}

export async function dequeueVoid(eventId: string): Promise<void> {
  const db = await getDb();
  await db.delete('voidQueue', eventId);
}

export async function queuedVoidsForMatch(matchId: string): Promise<QueuedVoid[]> {
  const db = await getDb();
  return db.getAllFromIndex('voidQueue', 'by-match', matchId);
}

/**
 * Send one queued removal now. If its event is still on its way up, that goes first: the server
 * can't remove what it hasn't got. If the event doesn't make it, both wait for the next flush.
 */
export async function sendQueuedVoid(matchId: string, eventId: string): Promise<void> {
  const db = await getDb();
  if (await db.get('eventQueue', eventId)) {
    await flushQueue();
    if (await db.get('eventQueue', eventId)) return;
  }
  // That flush may have sent the removal as well.
  if (!(await db.get('voidQueue', eventId))) return;
  // Removed, or refused for good (the match ended meanwhile): either way the server has answered,
  // and the refetch that follows shows which. A retry stays queued.
  if ((await sendVoid(matchId, eventId)) !== 'retry') await dequeueVoid(eventId);
}

/** Ask the server to void one event. Never throws: the outcome says what to do next. */
async function sendVoid(matchId: string, eventId: string): Promise<VoidOutcome> {
  try {
    await apiPost(`/api/matches/${matchId}/events/${eventId}/void`, {});
    return 'done';
  } catch (error) {
    return voidOutcome(error);
  }
}

/**
 * Flush all queued events to the server, grouped by match, via the idempotent batch endpoint.
 * Accepted and duplicate ids are both cleared (a duplicate means the server already has it).
 * Then send queued removals, then clock changes. Returns the number reconciled.
 */
export async function flushQueue(): Promise<number> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  // One flush at a time: two at once would send the same clock change twice, out of order.
  flushing ??= (async () => {
    try {
      return (await flushEvents()) + (await flushVoids()) + (await flushClock());
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

let flushing: Promise<number> | null = null;

/**
 * Clock changes go last, one match at a time and in the order they were tapped, each telling the
 * server how long ago it was tapped so the clock is right however late it lands. A match's go
 * only once its removals have landed: after full time the server refuses a removal.
 */
async function flushClock(): Promise<number> {
  const db = await getDb();
  const all = await db.getAll('clockQueue');
  const byMatch = new Map<string, QueuedClockAction[]>();
  for (const a of all) byMatch.set(a.matchId, [...(byMatch.get(a.matchId) ?? []), a]);

  let settled = 0;
  for (const [matchId, actions] of byMatch) {
    if ((await db.countFromIndex('voidQueue', 'by-match', matchId)) > 0) continue;
    for (const a of actions.sort((x, y) => x.tappedAt - y.tappedAt)) {
      try {
        await apiPost(`/api/matches/${matchId}/clock`, {
          action: a.action,
          period: a.period,
          ageMs: Math.max(0, Date.now() - a.tappedAt),
        });
      } catch (error) {
        // Not sent: keep it, and the ones after it, in order for the next flush.
        if (clockOutcome(error) === 'retry') break;
      }
      await db.delete('clockQueue', a.id);
      settled++;
    }
  }
  return settled;
}

/**
 * A removal leaves the queue once the server has settled it either way. One it refused (the
 * match ended meanwhile) is dropped too: the event stands, and the next refetch shows it again.
 */
async function flushVoids(): Promise<number> {
  const db = await getDb();
  let settled = 0;
  for (const v of await db.getAll('voidQueue')) {
    const event = await db.get('eventQueue', v.eventId);
    // Its event may not be up yet, so the removal waits for it.
    if (event?.sent) continue;
    if (event) {
      // The server turned the event down: there's nothing there to remove, and nothing to keep.
      await dequeueEvents([v.eventId]);
      await dequeueVoid(v.eventId);
      settled++;
      continue;
    }
    if ((await sendVoid(v.matchId, v.eventId)) === 'retry') continue;
    await dequeueVoid(v.eventId);
    settled++;
  }
  return settled;
}

async function flushEvents(): Promise<number> {
  const db = await getDb();
  // Read and marked in one step, so an Undo either gets in first and the event never goes, or
  // knows that it went (see `forgetUnsent`).
  const tx = db.transaction('eventQueue', 'readwrite');
  const all = await tx.store.getAll();
  await Promise.all(all.map((e) => tx.store.put({ ...e, sent: true })));
  await tx.done;
  if (all.length === 0) return 0;

  const byMatch = new Map<string, QueuedEvent[]>();
  for (const e of all) {
    const list = byMatch.get(e.matchId) ?? [];
    list.push(e);
    byMatch.set(e.matchId, list);
  }

  let reconciled = 0;
  for (const [matchId, events] of byMatch) {
    try {
      const result = await apiPost<BatchUploadResult>('/api/sync/events', {
        matchId,
        events: events.map(({ queuedAt: _q, attempts: _a, sent: _s, ...rest }) => rest),
      });
      const done = [...result.accepted, ...result.duplicates];
      await dequeueEvents(done);
      reconciled += done.length;
      // Rejected events are left in the queue with a bumped attempt count for inspection.
      for (const r of result.rejected) {
        const existing = await db.get('eventQueue', r.id);
        if (!existing) continue;
        const attempts = existing.attempts + 1;
        await db.put('eventQueue', { ...existing, attempts, sent: false });
      }
    } catch (error) {
      if (isMatchGone(error)) {
        // An owner deleted the match, so there's nothing left to record these against.
        await dequeueEvents(events.map((e) => e.id));
        reconciled += events.length;
      } else if (clockOutcome(error) === 'refused') {
        // Turned down outright (say this person is no longer a scorer): the server hasn't got
        // them, so an Undo is free to forget them.
        for (const { id } of events) {
          const existing = await db.get('eventQueue', id);
          if (existing) await db.put('eventQueue', { ...existing, sent: false });
        }
      }
      // Anything else (no signal, a server fault) leaves the batch queued for the next flush.
    }
  }
  return reconciled;
}
