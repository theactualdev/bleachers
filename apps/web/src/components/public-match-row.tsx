import Link from 'next/link';
import { KickoffTime } from '@/components/kickoff-time';
import { Badge, LiveDot } from '@/components/ui/misc';
import { isHalfTime, type ClockFields } from '@/lib/match-clock';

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

function statusBadge(m: PublicMatchRowData) {
  // Paused is still in play (half time, a stoppage): it reads as live, labelled so.
  if (m.status === 'LIVE' || m.status === 'PAUSED') {
    return (
      <Badge variant="live" className="shrink-0">
        <LiveDot />
        {isHalfTime(m) ? 'HT' : m.status === 'PAUSED' ? 'Paused' : 'Live'}
      </Badge>
    );
  }
  // A fixture: the day and the kick-off, which is what a parent needs to get there. Two short
  // lines rather than a badge, so the team names beside it keep their room.
  if (m.status === 'SCHEDULED') {
    return <KickoffTime iso={m.scheduledAt} stacked className="text-ink-3 shrink-0 text-xs" />;
  }
  const label = m.status === 'COMPLETED' ? 'FT' : 'Abandoned';
  return (
    <Badge variant="muted" className="shrink-0">
      {label}
    </Badge>
  );
}

/** One match on a public page (club, competition): both teams, the score and where it stands. */
export function PublicMatchRow({ match: m }: { match: PublicMatchRowData }) {
  return (
    <Link href={`/m/${m.id}`}>
      <div className="glass rim ease-spring flex items-center gap-3 rounded-xl p-3 transition-all duration-200 active:scale-[0.99]">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <TeamMark team={m.homeTeam} className="h-6 w-6" />
          <span className="text-ink-1 truncate text-sm font-medium">{m.homeTeam.name}</span>
          {m.status === 'SCHEDULED' ? (
            <span className="text-ink-3 shrink-0 text-sm">v</span>
          ) : (
            <span
              className="font-display tabnums text-ink-1 shrink-0 text-lg leading-none"
              aria-label={`${m.homeScore}–${m.awayScore}`}
            >
              {m.homeScore}
              <span className="text-ink-3 mx-1">–</span>
              {m.awayScore}
            </span>
          )}
          <span className="text-ink-1 truncate text-sm font-medium">{m.awayTeam.name}</span>
          <TeamMark team={m.awayTeam} className="h-6 w-6" />
        </div>
        {statusBadge(m)}
      </div>
    </Link>
  );
}
