import Link from 'next/link';
import { InPlayBadge } from '@/components/in-play-badge';
import { KickoffTime, MatchDay } from '@/components/kickoff-time';
import { isInPlay, type ClockFields } from '@/lib/match-clock';

export interface PublicTeamMark {
  name: string;
  colors: { primary: string; secondary?: string };
  logo: string | null;
}

/** The clock comes along so a row can tell half time from a pause. */
export interface PublicMatchRowData extends ClockFields {
  id: string;
  scheduledAt: string;
  homeTeam: PublicTeamMark;
  awayTeam: PublicTeamMark;
  homeScore: number;
  awayScore: number;
}

/** Team logo, or the team-coloured swatch `Avatar` renders when there's no logo. */
export function TeamMark({ team, className }: { team: PublicTeamMark; className: string }) {
  if (team.logo) {
    return (
      <img src={team.logo} alt="" className={`shrink-0 rounded-md object-cover ${className}`} />
    );
  }
  return (
    <div
      className={`border-hairline shrink-0 overflow-hidden rounded-md border ${className}`}
      style={{
        background: team.colors.secondary
          ? `linear-gradient(135deg, ${team.colors.primary} 50%, ${team.colors.secondary} 50%)`
          : team.colors.primary,
      }}
      aria-hidden="true"
    />
  );
}

/** Where a match stands: being played, when it kicks off, or that it's over and when it was. */
function Status({ match: m }: { match: PublicMatchRowData }) {
  if (isInPlay(m.status)) return <InPlayBadge match={m} />;
  // A fixture: the day and the kick-off, which is what a parent needs to get there.
  if (m.status === 'SCHEDULED') {
    return <KickoffTime iso={m.scheduledAt} stacked className="text-ink-3 text-xs" />;
  }
  return (
    <span className="text-ink-3 flex flex-col items-end text-xs leading-tight">
      <span className="text-ink-1 font-medium">
        {m.status === 'COMPLETED' ? 'FT' : 'Abandoned'}
      </span>
      <MatchDay iso={m.scheduledAt} />
    </span>
  );
}

/** One side of a match. The name wraps rather than being cut: "Audi…" could be anyone. */
function Side({ team, score }: { team: PublicTeamMark; score: number | null }) {
  return (
    <div className="flex items-center gap-2">
      <TeamMark team={team} className="h-6 w-6" />
      <span className="text-ink-1 min-w-0 flex-1 break-words text-sm font-medium leading-tight">
        {team.name}
      </span>
      {score !== null && (
        <span className="font-display tabnums text-ink-1 shrink-0 text-lg leading-none">
          {score}
        </span>
      )}
    </div>
  );
}

/** One match on a public page (club, team, competition): both teams, the score, where it stands. */
export function PublicMatchRow({ match: m }: { match: PublicMatchRowData }) {
  // Not played yet: no 0–0 it hasn't got.
  const played = m.status !== 'SCHEDULED';
  return (
    <Link
      href={`/m/${m.id}`}
      className="glass rim ease-spring flex items-center gap-3 rounded-xl p-3 transition-all duration-200 active:scale-[0.99]"
    >
      <div className="min-w-0 flex-1 space-y-2">
        <Side team={m.homeTeam} score={played ? m.homeScore : null} />
        <Side team={m.awayTeam} score={played ? m.awayScore : null} />
      </div>
      {/* As wide as "Abandoned", so the scores line up from one row to the next. */}
      <div className="border-hairline flex min-h-10 min-w-20 shrink-0 items-center justify-end border-l pl-3">
        <Status match={m} />
      </div>
    </Link>
  );
}
