import { ApiError, isMatchGone } from '../api';

/**
 * How a request to void (remove) an event ended:
 * - `done`: the event is voided on the server. That includes a server that had already voided it
 *   (another device, or a second tap) or no longer has it: removed either way.
 * - `refused`: the server won't void it, most often because the match is over. Final.
 * - `retry`: no answer worth acting on (no connection, a server fault, an expired session): keep
 *   the removal queued and send it again.
 */
export type VoidOutcome = 'done' | 'refused' | 'retry';

export function voidOutcome(error: unknown): VoidOutcome {
  if (error instanceof ApiError) {
    if (error.status === 404 && error.message === 'Event not found') return 'done';
    if (isMatchGone(error)) return 'done';
    if (error.status === 400 && /already voided/i.test(error.message)) return 'done';
  }
  return clockOutcome(error);
}

/**
 * How a queued clock change (pause, half time, full time), or a batch of events, that the server
 * didn't accept ended:
 * `refused` is final (the match had already moved on, say another scorer paused it first), so it
 * leaves the queue and the next refetch shows the server's clock. `retry` keeps it queued. A 404
 * is only final in the API's own words (see `isMatchGone`).
 */
export function clockOutcome(error: unknown): 'refused' | 'retry' {
  if (!(error instanceof ApiError)) return 'retry';
  if (error.status === 401 || error.status === 408 || error.status === 429) return 'retry';
  if (error.status >= 500) return 'retry';
  if (error.status === 404 && !isMatchGone(error)) return 'retry';
  return 'refused';
}
