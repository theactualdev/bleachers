'use client';

import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Button } from '@/components/ui/button';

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
  const keepRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    // Start on "Keep it": a stray Enter must not remove anything.
    keepRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-event-title"
            className="glass-strong rim fixed inset-x-0 bottom-0 z-50 mx-auto max-w-2xl rounded-t-3xl p-5 pb-[max(2rem,env(safe-area-inset-bottom))]"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-white/20" />
            <p id="remove-event-title" className="text-ink-1 text-center text-lg font-semibold">
              Remove this event?
            </p>
            <p className="text-ink-2 mt-1 text-center text-sm">{description}</p>
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <Button ref={keepRef} variant="glass" onClick={onClose}>
                Keep it
              </Button>
              <Button variant="danger" onClick={onConfirm}>
                Remove
              </Button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
