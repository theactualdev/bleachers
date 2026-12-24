import Link from 'next/link';
import type { ReactNode } from 'react';
import { getEventType, type SportConfig, withFollowUps } from '@bleachers/sport-engine';
import type { TimelineEntry } from '@bleachers/types';

/**
 * What happened and who did it: "Goal · Ade Bello (Chidi Okafor)", the way football writes a
 * scorer and their assist. With no scorer named, the one who assisted is called that, or they'd
 * read as the scorer.
 */
export function EventNames({
  label,
  player,
  followUp,
}: {
  label: string;
  player: ReactNode;
  /** Its assist: what it's called, and who, if they were named. */
  followUp?: { label: string; player: ReactNode } | null;
}) {
  return (
    <span className="min-w-0">
      <span className="font-medium">{label}</span>{' '}
      {(player || followUp) && (
        <span className="text-ink-3">
          · {player}
          {player && followUp && <> ({followUp.player ?? followUp.label.toLowerCase()})</>}
          {!player && followUp && (
            <>
              {followUp.label.toLowerCase()} {followUp.player}
            </>
          )}
        </span>
      )}
    </span>
  );
}

/** A match's events, newest first, with the running score beside each goal. */
export function MatchTimeline({
  timeline,
  config,
  nameOf,
  minute,
  homeColor,
  awayColor,
  linkPlayers = false,
}: {
  timeline: readonly TimelineEntry[];
  config: SportConfig;
  nameOf: (playerId: string) => string;
  minute: (e: TimelineEntry) => string;
  homeColor: string;
  awayColor: string;
  /** Whether names open the player's page, which only the club can see. */
  linkPlayers?: boolean;
}) {
  const labelOf = (t: TimelineEntry) => getEventType(config, t.type)?.label ?? t.label;
  const playerOf = (t: TimelineEntry) => {
    if (!t.playerId) return null;
    const name = nameOf(t.playerId);
    if (!linkPlayers) return name;
    return (
      <Link href={`/players/${t.playerId}`} className="hover:text-ink-1">
        {name}
      </Link>
    );
  };

  return (
    <div className="space-y-1.5">
      {withFollowUps(config, [...timeline].reverse()).map(({ event: t, followUp }) => (
        <div key={t.eventId} className="text-ink-1 flex items-center gap-2.5 text-sm">
          <span className="text-ink-3 tabnums w-10 shrink-0 text-xs">{minute(t)}</span>
          <span
            className="h-4 w-1 shrink-0 rounded-full"
            style={{ backgroundColor: t.side === 'HOME' ? homeColor : awayColor }}
          />
          <EventNames
            label={labelOf(t)}
            player={playerOf(t)}
            followUp={followUp && { label: labelOf(followUp), player: playerOf(followUp) }}
          />
          {t.isScoring && (
            <span className="font-display tabnums text-ink-1 ml-auto shrink-0 text-base">
              {t.scoreAfter[0]}–{t.scoreAfter[1]}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
