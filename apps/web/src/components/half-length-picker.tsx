'use client';

import { useId } from 'react';
import { cn } from '@/lib/utils';

/** The half lengths on offer, in minutes: youth formats run from 10-minute halves up to 45. */
export const HALF_LENGTHS = [10, 15, 20, 25, 30, 35, 40, 45];

/**
 * How long each half lasts. Youth matches rarely play 45: under-12s often play 30, younger teams
 * less. The clock uses it for half time and added time.
 */
export function HalfLengthPicker({
  value,
  onChange,
}: {
  value: number;
  onChange: (minutes: number) => void;
}) {
  const labelId = useId();
  return (
    <div>
      <p id={labelId} className="text-eyebrow text-ink-3 mb-2">
        Half length
      </p>
      <div role="radiogroup" aria-labelledby={labelId} className="flex flex-wrap gap-2">
        {HALF_LENGTHS.map((minutes) => (
          <button
            key={minutes}
            type="button"
            role="radio"
            aria-checked={value === minutes}
            onClick={() => onChange(minutes)}
            className={cn(
              'ease-spring rounded-pill tabnums h-9 px-3.5 text-sm font-semibold transition-all duration-200 active:scale-95',
              value === minutes
                ? 'bg-brand text-brand-ink shadow-button'
                : 'glass text-ink-2 hover:text-ink-1',
            )}
          >
            {minutes} min
          </button>
        ))}
      </div>
      <p className="text-ink-3 mt-1.5 text-xs">
        Each half. Time past it counts as added time ({value}+2&apos;).
      </p>
    </div>
  );
}
