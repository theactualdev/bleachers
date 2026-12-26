'use client';

import { useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/sheet';
import { apiDelete, ApiError } from '@/lib/api';

/**
 * Confirms taking someone out of the club, or leaving it yourself. Their access goes at once, and
 * only a new invite brings it back, so it starts on staying as things are.
 */
export function RemoveMemberSheet({
  orgId,
  club,
  member,
  open,
  onClose,
}: {
  orgId: string;
  club: string;
  /** Kept after it closes, so the sheet doesn't change its words on the way out. */
  member: { userId: string; label: string; isMe: boolean } | null;
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const keepRef = useRef<HTMLButtonElement>(null);
  const remove = useMutation({
    mutationFn: (userId: string) => apiDelete(`/api/orgs/${orgId}/members/${userId}`),
    onSuccess: async () => {
      if (member?.isMe) {
        // Which club comes up next is settled by the new list; this one's settings aren't theirs.
        router.replace('/');
        await qc.invalidateQueries({ queryKey: ['me'] });
        return;
      }
      await qc.invalidateQueries({ queryKey: ['org-members', orgId] });
      onClose();
    },
  });

  function close() {
    if (remove.isPending) return;
    remove.reset();
    onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      title={member?.isMe ? `Leave ${club}?` : `Remove ${member?.label ?? 'them'}?`}
      initialFocus={keepRef}
    >
      <div className="space-y-4">
        <p className="text-ink-2 text-center text-sm">
          {member?.isMe
            ? 'You’ll lose access straight away. Another owner can invite you back.'
            : `They’ll lose access to ${club} straight away. Everything they recorded stays, and you can invite them again.`}
        </p>
        {remove.isError && (
          <p role="alert" className="text-negative text-center text-sm">
            {remove.error instanceof ApiError
              ? remove.error.message
              : 'That didn’t go through. Check your signal and try again.'}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2.5">
          <Button ref={keepRef} variant="glass" disabled={remove.isPending} onClick={close}>
            {member?.isMe ? 'Stay' : 'Keep them'}
          </Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() => member && remove.mutate(member.userId)}
          >
            {remove.isPending && <Spinner />} {member?.isMe ? 'Leave' : 'Remove'}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
