'use client';

import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Failed-load state: never render blankness when a query errors. */
export function QueryErrorState({
  what,
  error,
  reason = error instanceof Error ? error.message : undefined,
  onRetry,
}: {
  what: string;
  error?: unknown;
  /** Said instead of the error's own message. */
  reason?: string;
  onRetry: () => void;
}) {
  return (
    <div className="glass rim relative overflow-hidden rounded-xl px-6 py-10 text-center">
      <p className="font-display text-ink-1 text-2xl font-bold tracking-tight">
        Couldn&apos;t load {what}
      </p>
      {reason && <p className="text-ink-3 mx-auto mt-1 max-w-xs text-sm">{reason}</p>}
      <Button variant="glass" className="mt-5" onClick={onRetry}>
        <RotateCcw className="h-4 w-4" /> Retry
      </Button>
    </div>
  );
}

/**
 * One part of a page that didn't load, said in a line with its own retry, so the rest of the
 * page stays usable. For what would otherwise quietly fall back: names shown as "Player", a
 * score shown as 0–0, a section left out.
 */
export function InlineQueryError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="glass border-hairline flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5"
    >
      <p className="text-ink-2 text-sm">Couldn’t load {what}</p>
      <Button variant="glass" size="sm" aria-label={`Retry ${what}`} onClick={onRetry}>
        <RotateCcw className="h-3.5 w-3.5" /> Retry
      </Button>
    </div>
  );
}
