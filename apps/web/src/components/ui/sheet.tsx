'use client';

import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useDialog } from '@/components/ui/use-dialog';

/**
 * A bottom sheet for a short task on top of a page: confirm a removal, edit a name.
 *
 * Portalled to <body>, like ImagePicker's cropper and for the same reason: a `.glass` ancestor
 * (backdrop-filter) would otherwise become the containing block for its `fixed` positioning.
 * Escape and the backdrop close it (see `useDialog`, which also looks after focus).
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  initialFocus,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useDialog({ open, onClose, panelRef, initialFocus });

  if (!mounted) return null;
  return createPortal(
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
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="glass-strong rim fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[85dvh] max-w-2xl overflow-y-auto rounded-t-3xl p-5 pb-[max(2rem,env(safe-area-inset-bottom))] focus:outline-none"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 320 }}
          >
            <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-white/20" />
            <h2 id={titleId} className="text-ink-1 text-center text-lg font-semibold">
              {title}
            </h2>
            {description && <p className="text-ink-2 mt-1 text-center text-sm">{description}</p>}
            <div className="mt-5">{children}</div>
          </motion.div>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
