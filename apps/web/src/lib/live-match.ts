'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { applyClockAction } from '@bleachers/sport-engine';
import type { ClockActionRequest } from '@bleachers/types';
import { isMatchGone } from './api';
import { useMatch } from './hooks';
import { timingOf, withQueuedClock, type QueuedClockAction } from './match-clock';
import { useKeep } from './offline/kept';
import { enqueueClock, flushQueue, queuedClockForMatch, queueSize } from './offline/queue';
import { useActiveOrgId } from './org-store';
import { useConnectivity } from './store';
import { uuid } from './utils';

export type ClockChange = Pick<ClockActionRequest, 'action' | 'period'>;

/**
 * One match as this phone knows it, and the way to run its clock. Clock changes (kick-off, pause,
 * half time, full time) work with no signal: each is queued and applied here at once, then sent
 * when the phone can reach the server. The data is the server's copy with the changes still
 * queued applied on top, so a reload or a lost connection mid-match keeps the scorer's clock.
 */
export function useLiveMatch(id: string, opts?: { refetchMs?: number }) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  const query = useMatch(id, opts);
  const { pending, setPending } = useConnectivity();

  const [queued, setQueued] = useState<QueuedClockAction[]>([]);
  const queuedRef = useRef<QueuedClockAction[]>([]);
  // Changes that have just left the queue. They stay applied until a copy of the match fetched
  // after they left arrives, or the clock would flick back to where it was for a moment.
  const [settled, setSettled] = useState<{ action: QueuedClockAction; at: number }[]>([]);

  const refreshQueued = useCallback(async () => {
    const rows = await queuedClockForMatch(id);
    const gone = queuedRef.current.filter((q) => !rows.some((r) => r.id === q.id));
    queuedRef.current = rows;
    setQueued(rows);
    if (gone.length === 0) return;
    const at = Date.now();
    setSettled((s) => [...s, ...gone.map((action) => ({ action, at }))]);
    for (const key of ['match', 'matches', 'match-stats', 'standings', 'top-scorers']) {
      void qc.invalidateQueries({ queryKey: [key, orgId] });
    }
  }, [id, orgId, qc]);

  // On load (changes queued before a reload), whenever the queue moves, and after each refetch.
  useEffect(() => {
    void refreshQueued();
  }, [refreshQueued, pending, query.dataUpdatedAt]);

  useEffect(() => {
    // The same list back when nothing has caught up, so a routine refetch doesn't re-render.
    setSettled((s) =>
      s.some((e) => e.at < query.dataUpdatedAt) ? s.filter((e) => e.at >= query.dataUpdatedAt) : s,
    );
  }, [query.dataUpdatedAt]);

  // The server's match, with the changes it has taken since this copy of it was fetched.
  const taken = useMemo(() => {
    if (!query.data) return undefined;
    const holding = settled.filter((e) => e.at >= query.dataUpdatedAt).map((e) => e.action);
    return withQueuedClock(query.data, holding);
  }, [query.data, query.dataUpdatedAt, settled]);
  // Without the changes still queued: those are on the phone already, and go back on top.
  useKeep(['match', orgId, id], taken, query.dataUpdatedAt);

  const data = useMemo(() => taken && withQueuedClock(taken, queued), [taken, queued]);

  const dataRef = useRef(data);
  useEffect(() => {
    dataRef.current = data;
  });

  /**
   * Make a clock change. Throws the engine's ClockTransitionError, and queues nothing, when the
   * match can't make it (a pause before kick-off, say).
   */
  const act = useCallback(
    async (change: ClockChange) => {
      const current = dataRef.current;
      if (!current) return;
      const tappedAt = Date.now();
      applyClockAction(current, change, tappedAt, timingOf(current));
      const entry: QueuedClockAction = { id: uuid(), matchId: id, ...change, tappedAt };
      await enqueueClock(entry);
      queuedRef.current = [...queuedRef.current, entry];
      setQueued(queuedRef.current);
      setPending(await queueSize());
      // Best effort now; with no signal the background sync sends it on reconnect.
      void (async () => {
        await flushQueue();
        setPending(await queueSize());
        await refreshQueued();
      })();
    },
    [id, refreshQueued, setPending],
  );

  // True even while an older copy is still held: a deleted match must not look live.
  const gone = isMatchGone(query.error);

  return { ...query, data, act, gone };
}
