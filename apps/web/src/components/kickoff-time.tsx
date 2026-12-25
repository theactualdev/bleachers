'use client';

import { useEffect, useState } from 'react';
import { kickoffParts, matchDay } from '@/lib/kickoff';
import { cn } from '@/lib/utils';

/**
 * A kick-off in words ("Sat 9 Jan, 10:30"), in the reader's own time zone. Public pages render on
 * the server, whose clock is UTC, so the words are only written once the page is on the phone:
 * the server's version would show the wrong time, then change under the reader.
 */
export function KickoffTime({
  iso,
  stacked = false,
  className,
}: {
  iso: string;
  /** The day over the time, for a narrow column beside a fixture's team names. */
  stacked?: boolean;
  className?: string;
}) {
  const [parts, setParts] = useState<{ day: string; time: string } | null>(null);
  useEffect(() => setParts(kickoffParts(iso)), [iso]);
  if (!parts) {
    return (
      <time dateTime={iso} className={className}>
        {'\u00a0'}
      </time>
    );
  }
  return stacked ? (
    <time dateTime={iso} className={cn('flex flex-col items-end leading-tight', className)}>
      <span>{parts.day}</span>
      <span className="tabnums text-ink-1">{parts.time}</span>
    </time>
  ) : (
    <time dateTime={iso} className={className}>
      {parts.day}, {parts.time}
    </time>
  );
}

/** The day a match was played ("Sat 12 Dec"), written once on the phone for the same reason. */
export function MatchDay({ iso, className }: { iso: string; className?: string }) {
  const [day, setDay] = useState<string | null>(null);
  useEffect(() => setDay(matchDay(iso)), [iso]);
  return (
    <time dateTime={iso} className={className}>
      {day ?? '\u00a0'}
    </time>
  );
}
