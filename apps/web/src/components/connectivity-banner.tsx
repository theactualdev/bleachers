'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { CloudOff, RefreshCw } from 'lucide-react';
import { useConnectivity } from '@/lib/store';

/**
 * A floating glass pill that appears when offline or while syncing queued events. It sits just
 * above the bottom nav and lets taps through: with no signal it stays up for the whole match, so
 * it must never be in the way of the scoring controls.
 */
export function ConnectivityBanner() {
  const { online, pending, syncing } = useConnectivity();
  // Only surface the banner when it's actionable — offline, or actually flushing
  // queued events. A background sync with nothing queued shouldn't flash a chip.
  const show = !online || pending > 0;

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 24, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 400, damping: 32 }}
          className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+max(0.5rem,env(safe-area-inset-bottom)))] z-30 mx-auto flex w-fit max-w-[92%] justify-center px-4"
        >
          <div className="glass-strong rim text-ink-1 rounded-pill flex items-center gap-2 px-4 py-2 text-xs font-medium">
            {!online ? (
              <>
                <CloudOff className="text-warning h-3.5 w-3.5" />
                Offline — {pending} change{pending === 1 ? '' : 's'} queued, syncing when you
                reconnect
              </>
            ) : (
              <>
                <RefreshCw className={`text-brand h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Syncing {pending} queued change{pending === 1 ? '' : 's'}…
              </>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
