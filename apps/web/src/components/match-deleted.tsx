import Link from 'next/link';
import { Button } from '@/components/ui/button';

/** In place of a match an owner has deleted, for anyone who still had it open or kept a link. */
export function MatchDeleted() {
  return (
    <div
      role="status"
      className="glass rim relative overflow-hidden rounded-xl px-6 py-10 text-center"
    >
      <p className="font-display text-ink-1 text-2xl font-bold tracking-tight">
        This match was deleted
      </p>
      <p className="text-ink-3 mx-auto mt-1 max-w-xs text-sm">
        An owner of the club removed it, with everything recorded in it.
      </p>
      <Link href="/" className="mt-5 inline-block">
        <Button variant="glass" tabIndex={-1}>
          Back to your matches
        </Button>
      </Link>
    </div>
  );
}
