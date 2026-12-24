import { useEffect, useState } from 'react';

/** Longer than the gap between the two taps of a double tap, shorter than anyone would notice. */
const DOUBLE_TAP_MS = 500;

/**
 * False for a moment after `value` changes. A screen that swaps one step for the next can use it to
 * ignore the second half of a double tap, which would otherwise press whatever just appeared there.
 */
export function useSettled<T>(value: T, ms = DOUBLE_TAP_MS): boolean {
  const [settledOn, setSettledOn] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettledOn(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settledOn === value;
}
