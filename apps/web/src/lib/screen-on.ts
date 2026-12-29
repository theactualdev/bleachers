'use client';

import { useEffect } from 'react';

/**
 * How long the screen stays on with nobody tapping it. Longer than any quiet half, so it only ever
 * runs out on a match somebody forgot to end, whose phone would otherwise stay on until it's flat.
 */
export const UNTOUCHED_MS = 60 * 60_000;

/**
 * Keeps the phone's screen on until the returned function is called. The power button still turns
 * it off, and the phone lets go by itself whenever the app isn't in front, so this asks again when
 * it's back.
 *
 * The phone may also say no: to save its battery, or because some only agree right after a tap.
 * Nothing can be done about it and scoring works regardless, so the next tap just asks again.
 */
export function keepScreenOn(nav: Navigator = navigator, doc: Document = document): () => void {
  if (!('wakeLock' in nav)) return () => {};
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  let stopped = false;
  let untouched: ReturnType<typeof setTimeout>;

  const letGo = () => void lock?.release();

  async function ask() {
    if (asking || (lock && !lock.released)) return;
    asking = true;
    try {
      lock = await nav.wakeLock.request('screen');
      if (stopped) letGo();
    } catch {
      // It said no: see above.
    } finally {
      asking = false;
    }
  }

  function inUse() {
    if (doc.visibilityState !== 'visible') return;
    clearTimeout(untouched);
    untouched = setTimeout(letGo, UNTOUCHED_MS);
    void ask();
  }

  inUse();
  doc.addEventListener('visibilitychange', inUse);
  // On the way down, so a tap counts whatever the button under it does with it.
  doc.addEventListener('click', inUse, true);
  return () => {
    stopped = true;
    clearTimeout(untouched);
    doc.removeEventListener('visibilitychange', inUse);
    doc.removeEventListener('click', inUse, true);
    letGo();
  };
}

/** Keeps the phone's screen on while `on`. */
export function useScreenOn(on: boolean) {
  useEffect(() => {
    if (on) return keepScreenOn();
  }, [on]);
}
