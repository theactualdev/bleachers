'use client';

import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';

/**
 * Confirms removing one event from the live timeline. A wrong goal is the commonest mistake a
 * scorer makes, and it is rarely the last thing they tapped, so this works on any row, not only
 * the newest one Undo reaches.
 */
export function RemoveEventSheet({
  description,
  open,
  onConfirm,
  onClose,
}: {
  /** What is being removed, e.g. "Goal · Ade Bello · 12'". */
  description: string;
  open: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  // Start on "Keep it": a stray Enter must not remove anything.
  const keepRef = useRef<HTMLButtonElement>(null);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Remove this event?"
      description={description}
      initialFocus={keepRef}
    >
      <div className="grid grid-cols-2 gap-2.5">
        <Button ref={keepRef} variant="glass" onClick={onClose}>
          Keep it
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          Remove
        </Button>
      </div>
    </Sheet>
  );
}
