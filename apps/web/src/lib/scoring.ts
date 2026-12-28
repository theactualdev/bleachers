'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  MatchEvent,
  MatchSide,
  MatchStats,
  RecordEventInput,
  StatTier,
} from '@bleachers/types';
import { getSportConfig, reduceMatch, withFollowUps } from '@bleachers/sport-engine';
import type { Sport } from '@bleachers/types';
import { isMatchGone } from './api';
import { keep } from './offline/kept';
import {
  enqueueEvent,
  enqueueVoid,
  flushQueue,
  forgetUnsent,
  queuedForMatch,
  queuedVoidsForMatch,
  queueSize,
  sendQueuedVoid,
} from './offline/queue';
import { useActiveOrgId } from './org-store';
import { useConnectivity } from './store';
import { uuid } from './utils';
import { useMatchEvents, type MatchWithTeams } from './hooks';

interface RecordArgs {
  type: string;
  side: MatchSide;
  playerId: string | null;
  period: number;
  clockMs: number;
  requiresPlayer: boolean;
}

/**
 * What still stands, latest first. Events recorded with no signal reach the server together and
 * share one `recordedAt`, so the match clock settles those.
 */
export function newestFirst(events: readonly MatchEvent[]): MatchEvent[] {
  return events
    .filter((e) => !e.voided)
    .sort(
      (a, b) =>
        b.recordedAt.localeCompare(a.recordedAt) || b.period - a.period || b.clockMs - a.clockMs,
    );
}

/**
 * Offline-first scoring state. Merges the server's events with a local overlay of events recorded
 * here that the server doesn't have yet, keyed by id so replays never double-count, and marks the
 * removals still on their way to the server. Derives all stats on the client via the same engine
 * the server uses — instant feedback, works offline.
 */
export function useLiveScoring(matchId: string, sport: Sport, tier: StatTier) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  const { pending, setPending } = useConnectivity();
  const {
    data: serverEvents,
    error: eventsError,
    dataUpdatedAt: eventsAt,
  } = useMatchEvents(matchId);
  const [overlay, setOverlay] = useState<Record<string, MatchEvent>>({});
  // Removals of synced events the server hasn't settled yet: queued (no signal) or in flight.
  const [localVoids, setLocalVoids] = useState<ReadonlySet<string>>(() => new Set());
  const inFlight = useRef(new Set<string>());
  const eventsKey = useMemo(() => ['match-events', orgId, matchId], [orgId, matchId]);

  // On mount, hydrate the overlay with any events still queued locally (unsynced across reloads).
  useEffect(() => {
    let active = true;
    void queuedForMatch(matchId).then((queued) => {
      if (!active || queued.length === 0) return;
      setOverlay((prev) => {
        const next = { ...prev };
        for (const q of queued) {
          if (!next[q.id]) next[q.id] = toOptimistic(q, matchId);
        }
        return next;
      });
    });
    return () => {
      active = false;
    };
  }, [matchId]);

  const localVoidsRef = useRef(localVoids);
  useEffect(() => {
    localVoidsRef.current = localVoids;
  });

  // Track the queued removals: on mount (they survive a reload) and whenever the queue changes,
  // e.g. the background sync just sent some.
  useEffect(() => {
    let active = true;
    void (async () => {
      const queued = new Set((await queuedVoidsForMatch(matchId)).map((v) => v.eventId));
      // One that has left the queue was settled by the server, removed or refused. Hold it until
      // a refetch brings the server's answer, or the event would flash back in the meantime.
      const settled = [...localVoidsRef.current].filter(
        (id) => !queued.has(id) && !inFlight.current.has(id),
      );
      if (settled.length > 0) await qc.refetchQueries({ queryKey: eventsKey });
      if (active) setLocalVoids(new Set([...queued, ...inFlight.current]));
    })();
    return () => {
      active = false;
    };
  }, [matchId, pending, qc, eventsKey]);

  const events: MatchEvent[] = useMemo(() => {
    const byId = new Map<string, MatchEvent>();
    // The server's copy is the truth once it has one, voided or not; the overlay only fills in
    // what was recorded here and hasn't reached it yet.
    for (const e of serverEvents ?? []) byId.set(e.id, e);
    for (const e of Object.values(overlay)) if (!byId.has(e.id)) byId.set(e.id, e);
    for (const id of localVoids) {
      const e = byId.get(id);
      if (e && !e.voided) byId.set(id, { ...e, voided: true, voidedAt: new Date().toISOString() });
    }
    return [...byId.values()];
  }, [serverEvents, overlay, localVoids]);
  const eventsRef = useRef(events);
  useEffect(() => {
    eventsRef.current = events;
  });

  const stats: MatchStats = useMemo(
    () => reduceMatch(getSportConfig(sport), matchId, events, tier),
    [events, matchId, sport, tier],
  );

  // Until the server's events are in, an empty timeline doesn't mean nothing was recorded.
  const loaded = serverEvents !== undefined;

  // Kept on the phone with what it has sent, whether or not the list came back since: gone after a
  // reload, a goal the server has would be scored again. The ones still queued are kept there.
  useEffect(() => {
    if (!loaded) return;
    let latest = true;
    void queuedForMatch(matchId)
      .then((queued) => {
        const waiting = new Set(queued.map((q) => q.id));
        if (latest)
          return keep(
            eventsKey,
            events.filter((e) => !waiting.has(e.id)),
            eventsAt,
          );
      })
      .catch(() => {});
    return () => {
      latest = false;
    };
  }, [loaded, events, eventsAt, eventsKey, matchId, pending]);

  // Going back to a list shows the score from here at once, not the one it loaded before kick-off.
  // Still marked out of date, so it's fetched again too: the clock may have moved as well.
  const [homeScore, awayScore] = stats.score;
  useEffect(() => {
    if (!loaded) return;
    const lists = { queryKey: ['matches', orgId] };
    qc.setQueriesData<MatchWithTeams[]>(lists, (old) =>
      old?.map((m) => (m.id === matchId && m.score ? { ...m, score: [homeScore, awayScore] } : m)),
    );
    void qc.invalidateQueries({ ...lists, refetchType: 'none' });
  }, [loaded, homeScore, awayScore, matchId, orgId, qc]);

  const syncNow = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    await flushQueue();
    setPending(await queueSize());
    void qc.invalidateQueries({ queryKey: eventsKey });
  }, [eventsKey, qc, setPending]);

  const record = useCallback(
    async (args: RecordArgs) => {
      const input: RecordEventInput = {
        id: uuid(),
        matchId,
        type: args.type,
        side: args.side,
        playerId: args.requiresPlayer ? args.playerId : null,
        period: args.period,
        clockMs: args.clockMs,
        clientRecordedAt: new Date().toISOString(),
      };
      // 1. Optimistic overlay for instant UI.
      setOverlay((prev) => ({ ...prev, [input.id]: toOptimistic(input, matchId) }));
      // 2. Durable queue (survives reload / offline).
      await enqueueEvent(input);
      setPending(await queueSize());
      // 3. Best-effort immediate sync.
      void syncNow();
      return input.id;
    },
    [matchId, setPending, syncNow],
  );

  /**
   * Remove one event: a mis-tap from ten minutes ago as much as the last one. The event's row stays
   * on the server, flagged voided, so the timeline, score and stats recompute without it.
   *
   * Works with no signal: unless the event was never sent, its removal is queued before it's sent
   * and keeps being sent until the server settles it. Calling this again for an event already on
   * its way out (a second tap on a closing sheet) does nothing.
   */
  const voidEvent = useCallback(
    async (target: MatchEvent) => {
      const id = target.id;
      const current = eventsRef.current.find((e) => e.id === id);
      if (!current || current.voided || inFlight.current.has(id)) return;
      inFlight.current.add(id);
      setLocalVoids((prev) => new Set(prev).add(id));

      try {
        // Never sent: forget it here and that's the whole removal.
        if (await forgetUnsent(id)) {
          setOverlay((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
          });
          return;
        }

        await enqueueVoid(matchId, id);
        setPending(await queueSize());
        if (typeof navigator !== 'undefined' && !navigator.onLine) return; // sent on reconnect
        await sendQueuedVoid(matchId, id);
      } finally {
        inFlight.current.delete(id);
        // Also wakes the queue tracker above, which settles this removal once the server's
        // answer is in.
        setPending(await queueSize());
      }
    },
    [matchId, setPending],
  );

  /**
   * Take back the last thing recorded, and say what it was (null when there's nothing left). A goal
   * and its assist are two taps, so two undos: the assist first, even when the two reached the
   * server together and carry the same time.
   */
  const undoLast = useCallback((): MatchEvent | null => {
    const active = newestFirst(events);
    const last = active[0];
    if (!last) return null;
    const line = withFollowUps(getSportConfig(sport), active).find((l) => l.event === last);
    const target = line?.followUp ?? last;
    void voidEvent(target);
    return target;
  }, [events, sport, voidEvent]);

  // Refetched after every tap, so it's often the first to hear that an owner deleted the match.
  const gone = isMatchGone(eventsError);

  return { events, stats, record, undoLast, voidEvent, syncNow, gone, loaded };
}

function toOptimistic(input: RecordEventInput, matchId: string): MatchEvent {
  return {
    id: input.id,
    matchId,
    type: input.type,
    side: input.side,
    playerId: input.playerId ?? null,
    period: input.period,
    clockMs: input.clockMs ?? 0,
    metadata: input.metadata ?? {},
    voided: false,
    voidedById: null,
    voidedAt: null,
    replacesEventId: input.replacesEventId ?? null,
    recordedById: 'local',
    recordedAt: input.clientRecordedAt ?? new Date().toISOString(),
  };
}
