import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/** Told about the text sizes in tailwind.config.ts, or it takes them for colours and drops them. */
const twMerge = extendTailwindMerge({
  extend: { classGroups: { 'font-size': [{ text: ['eyebrow', 'stat', 'score-sm', 'score'] }] } },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Format match clock ms as mm:ss. A moment's minute (1', 45+2') is `minuteOf` in match-clock. */
export function formatClock(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** A UUID that works offline (crypto.randomUUID is available in all modern browsers). */
export function uuid(): string {
  return crypto.randomUUID();
}
