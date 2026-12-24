import { type RefObject, useEffect, useRef } from 'react';

/**
 * How every bottom sheet behaves at the keyboard: focus starts on `initialFocus` (or the panel
 * itself) and goes back to whatever had it when the sheet closes, usually the button that opened
 * it. Escape closes it, but only while it's the topmost dialog, so one opened from inside it (the
 * photo cropper) closes on its own first.
 */
export function useDialog({
  open,
  onClose,
  panelRef,
  initialFocus,
}: {
  open: boolean;
  onClose: () => void;
  /** The element with `role="dialog"`, `aria-modal` and `tabIndex={-1}`. */
  panelRef: RefObject<HTMLElement | null>;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  // Callers pass inline closures; reading the latest through a ref keeps the open effect from
  // re-running (and re-grabbing focus) on every parent render, such as a ticking match clock.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (initialFocus?.current ?? panelRef.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // The one opened last comes last in the document, so it's the one on top.
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (dialogs[dialogs.length - 1] === panelRef.current) onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [open, initialFocus, panelRef]);
}
