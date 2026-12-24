'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { MatchStats } from '@bleachers/types';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/sheet';
import { ApiError } from '@/lib/api';
import { useDeleteMatch, type MatchWithTeams } from '@/lib/hooks';
import { formatKickoff } from '@/lib/kickoff';
import { deletionLoss } from '@/lib/match-summary';

/**
 * Confirms deleting a whole match, for one started by mistake. Owners only, and for good: so it
 * names the match and what goes with it, and starts on "Keep it".
 */
export function DeleteMatchSheet({
  match,
  timeline,
  open,
  onClose,
}: {
  match: MatchWithTeams;
  /** What's been recorded. Undefined while that isn't known, and the sheet says so. */
  timeline: MatchStats['timeline'] | undefined;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const remove = useDeleteMatch(match.id);
  // Start on "Keep it": a stray Enter must not delete anything.
  const keepRef = useRef<HTMLButtonElement>(null);
  // Until the home page opens too, or a second tap would land on a match that's gone.
  const deleting = remove.isPending || remove.isSuccess;

  function close() {
    if (deleting) return;
    remove.reset();
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Delete this match?"
      description={`${match.homeTeam.name} v ${match.awayTeam.name} · ${formatKickoff(match.scheduledAt)}`}
      initialFocus={keepRef}
    >
      <div className="space-y-4">
        <p className="text-ink-2 text-center text-sm">
          {deletionLoss(timeline)}{' '}
          <span className="text-ink-1 font-medium">This can’t be undone.</span>
        </p>
        {remove.isError && (
          <p role="alert" className="text-negative text-center text-sm">
            {remove.error instanceof ApiError
              ? remove.error.message
              : 'Couldn’t delete this match. Check your signal and try again.'}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <Button ref={keepRef} variant="glass" disabled={deleting} onClick={close}>
            Keep it
          </Button>
          <Button
            variant="danger"
            disabled={deleting}
            onClick={() => remove.mutate(undefined, { onSuccess: () => router.replace('/') })}
          >
            {deleting && <Spinner />} Delete
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
