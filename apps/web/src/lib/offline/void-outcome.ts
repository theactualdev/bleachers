import { ApiError } from '../api';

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
  if (!(error instanceof ApiError)) return 'retry';
  if (error.status === 404) return 'done';
  if (error.status === 400 && /already voided/i.test(error.message)) return 'done';
  if (error.status === 401 || error.status === 408 || error.status === 429) return 'retry';
  if (error.status >= 500) return 'retry';
  return 'refused';
}
