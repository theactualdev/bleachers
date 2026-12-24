'use client';

import { useId, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { ChainPrompt } from '@bleachers/sport-engine';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { useDialog } from '@/components/ui/use-dialog';

export interface ChainPlayer {
  playerId: string;
  name: string;
  jersey: string | null;
  photo: string | null;
}

/** The optional chained follow-up (e.g. Goal → "Who assisted?"). Fully config-driven. */
export function ChainDialog({
  prompt,
  players,
  onAnswer,
  onSkip,
}: {
  prompt: ChainPrompt | null;
  players: ChainPlayer[];
  onAnswer: (playerId: string) => void;
  onSkip: () => void;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useDialog({ open: !!prompt, onClose: onSkip, panelRef });

  return (
    <AnimatePresence>
      {prompt && (
        <>
          <motion.div
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onSkip}
          />
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="glass-strong rim fixed inset-x-0 bottom-0 z-[70] mx-auto max-h-[72dvh] max-w-2xl overflow-y-auto rounded-t-3xl p-5 pb-[max(2rem,env(safe-area-inset-bottom))] focus:outline-none"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-white/20" />
            <p id={titleId} className="text-ink-1 mb-4 text-center text-lg font-semibold">
              {prompt.title}
            </p>
            <div className="grid grid-cols-3 gap-2.5">
              {players.map((p) => (
                <button
                  key={p.playerId}
                  onClick={() => onAnswer(p.playerId)}
                  className="glass ease-spring text-ink-1 flex h-24 flex-col items-center justify-center gap-1 rounded-md px-2 text-center text-xs font-medium transition-all duration-200 active:scale-95"
                >
                  <Avatar src={p.photo} name={p.jersey ?? p.name} size="sm" />
                  {p.jersey && (
                    <span className="font-display text-sm font-bold leading-none">{p.jersey}</span>
                  )}
                  <span className="line-clamp-2 leading-tight">{p.name}</span>
                </button>
              ))}
            </div>
            {prompt.optional && (
              <Button variant="ghost" className="mt-4 w-full" onClick={onSkip}>
                Skip
              </Button>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
