'use client';

import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';

/** Space kept between the menu and its button, and between it and the edge of the screen. */
const GAP = 8;
const MAX_HEIGHT = 256;

interface Place {
  left: number;
  width: number;
  maxHeight: number;
  /** One of the two: below its button, or above it when there's more room there. */
  top?: number;
  bottom?: number;
}

function placeBy(anchor: HTMLElement, wanted?: number): Place {
  const box = anchor.getBoundingClientRect();
  const width = Math.min(wanted ?? box.width, window.innerWidth - 2 * GAP);
  const left = Math.max(GAP, Math.min(box.left, window.innerWidth - width - GAP));
  const below = window.innerHeight - box.bottom - 2 * GAP;
  const above = box.top - 2 * GAP;
  return below >= MAX_HEIGHT || below >= above
    ? { left, width, maxHeight: Math.min(MAX_HEIGHT, below), top: box.bottom + GAP }
    : {
        left,
        width,
        maxHeight: Math.min(MAX_HEIGHT, above),
        bottom: window.innerHeight - box.top + GAP,
      };
}

/**
 * The list a button opens (`Select`, the club switcher). Portalled to <body>, or the card or
 * header it opens from would cut it off at its edge and show through it.
 *
 * Focus moves to the chosen `role="option"`, the arrow keys move between them, and Escape or a tap
 * elsewhere closes it, giving focus back to the button.
 */
export function PopupMenu({
  open,
  onClose,
  anchorRef,
  width,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** The button it opens from. */
  anchorRef: RefObject<HTMLElement | null>;
  /** In pixels; left out, as wide as its button. */
  width?: number;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Callers pass inline closures; see useDialog.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useLayoutEffect(() => {
    if (!open) return;
    const follow = () => {
      if (anchorRef.current) setPlace(placeBy(anchorRef.current, width));
    };
    follow();
    window.addEventListener('scroll', follow, { capture: true, passive: true });
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow, { capture: true });
      window.removeEventListener('resize', follow);
    };
  }, [open, anchorRef, width]);

  const shown = open && place !== null;
  useEffect(() => {
    if (!shown) return;
    const options = () => [
      ...(menuRef.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? []),
    ];
    const chosen = options().find((o) => o.getAttribute('aria-selected') === 'true');
    (chosen ?? options()[0])?.focus({ preventScroll: true });

    const close = (refocus: boolean) => {
      if (refocus) anchorRef.current?.focus({ preventScroll: true });
      onCloseRef.current();
    };
    const onDown = (e: PointerEvent) => {
      const at = e.target as Node;
      // The button's own click closes it.
      if (!menuRef.current?.contains(at) && !anchorRef.current?.contains(at)) close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Tab') {
        // Only the menu: a sheet it was opened from stays.
        e.stopPropagation();
        close(true);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const all = options();
        const next = all.indexOf(document.activeElement as HTMLElement);
        all[(next + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [shown, anchorRef]);

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {shown && (
        <motion.div
          ref={menuRef}
          initial={{ opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 500, damping: 34 }}
          style={place}
          className="menu-surface fixed z-[60] overflow-auto overscroll-contain rounded-md p-1.5"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
