'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import type { TeamColors } from '@bleachers/types';
import { useMatchStats, type MatchWithTeams } from '@/lib/hooks';
import { isInPlay } from '@/lib/match-clock';
import { InPlayBadge } from '@/components/in-play-badge';
import { KickoffTime, MatchDay } from '@/components/kickoff-time';
import { Avatar } from '@/components/ui/avatar';
import { Badge, Skeleton } from '@/components/ui/misc';

/**
 * The signature surface: a frosted scorecard lit from behind by each team's
 * colour, with an oversized condensed score. Every match in the app is one of
 * these — the Apple-Sports "team-tinted glass" moment.
 */
export function MatchCard({ match }: { match: MatchWithTeams }) {
  // Half time is still the match: it reads, polls and opens like the rest of it.
  const inPlay = isInPlay(match.status);
  const scheduled = match.status === 'SCHEDULED';
  const decided = match.status === 'COMPLETED';
  // The list brings each score with it. Only a server from before it did leaves the card to ask.
  const asks = !match.score && !scheduled;
  const { data: stats, isError } = useMatchStats(match.id, {
    enabled: asks,
    refetchMs: inPlay ? 15_000 : undefined,
  });
  const score = match.score ?? stats?.score;
  const href = inPlay || scheduled ? `/matches/${match.id}/live` : `/matches/${match.id}`;

  const homeColors = match.homeTeam.colors as TeamColors;
  const awayColors = match.awayTeam.colors as TeamColors;
  const homeColor = homeColors.primary;
  const awayColor = awayColors.primary;
  // Dim the trailing side once a result exists so the eye lands on the winner.
  const homeLead = decided && !!score && score[0] > score[1];
  const awayLead = decided && !!score && score[1] > score[0];
  // Never a 0 it hasn't got: nothing before kick-off, a gap while it's on its way.
  const shown = (side: 0 | 1): ScoreShown => {
    if (scheduled) return 'none';
    return score?.[side] ?? (isError ? 'unknown' : 'loading');
  };

  return (
    <Link href={href}>
      {/* Not an <article>: a link takes no name from inside one, and reads out as just "link". */}
      <motion.div
        whileTap={{ scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 500, damping: 32 }}
        className="glass rim relative overflow-hidden rounded-xl p-5"
      >
        {/* Team-coloured light bleeding up from behind the glass. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 opacity-40 blur-2xl"
          style={{
            background: `radial-gradient(60% 100% at 12% 100%, ${homeColor}, transparent 70%), radial-gradient(60% 100% at 88% 100%, ${awayColor}, transparent 70%)`,
          }}
        />

        <div className="relative">
          <div className="mb-4 flex items-center justify-between">
            {inPlay ? (
              <InPlayBadge match={match} />
            ) : scheduled ? (
              <Badge variant="muted">
                <KickoffTime iso={match.scheduledAt} />
              </Badge>
            ) : (
              <>
                <Badge variant="muted">{decided ? 'FT' : 'Abandoned'}</Badge>
                <MatchDay iso={match.scheduledAt} className="text-ink-3 text-xs" />
              </>
            )}
          </div>

          <div className="space-y-2.5">
            <ScoreRow
              name={match.homeTeam.name}
              logo={match.homeTeam.logo}
              colors={homeColors}
              value={shown(0)}
              lead={homeLead}
              dim={decided && !homeLead}
            />
            <ScoreRow
              name={match.awayTeam.name}
              logo={match.awayTeam.logo}
              colors={awayColors}
              value={shown(1)}
              lead={awayLead}
              dim={decided && !awayLead}
            />
          </div>

          {match.venue && <p className="text-ink-3 mt-4 truncate text-xs">{match.venue}</p>}
        </div>
      </motion.div>
    </Link>
  );
}

type ScoreShown = number | 'none' | 'loading' | 'unknown';

function ScoreRow({
  name,
  logo,
  colors,
  value,
  lead,
  dim,
}: {
  name: string;
  logo?: string | null;
  colors: TeamColors;
  value: ScoreShown;
  lead: boolean;
  dim: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar src={logo} name={name} color={colors} size="sm" shape="square" />
        <span className={`truncate text-[15px] font-semibold ${dim ? 'text-ink-2' : 'text-ink-1'}`}>
          {name}
        </span>
        {lead && (
          <svg viewBox="0 0 8 10" className="text-ink-1 h-2.5 w-2.5 shrink-0" aria-hidden>
            <path d="M0 0l8 5-8 5z" fill="currentColor" />
          </svg>
        )}
      </div>
      {value === 'loading' ? (
        <Skeleton className="h-8 w-6 shrink-0" />
      ) : value !== 'none' ? (
        <span
          className={`font-display tabnums text-score-sm shrink-0 leading-none ${
            dim ? 'text-ink-2' : 'text-ink-1'
          }`}
        >
          {value === 'unknown' ? '–' : value}
        </span>
      ) : null}
    </div>
  );
}
