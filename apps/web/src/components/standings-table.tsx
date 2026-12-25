import Link from 'next/link';
import type { StandingsEntry } from '@bleachers/types';

/** Each column's heading as it's written, and in full for a screen reader or a hover. */
const COLUMNS = [
  { short: 'P', full: 'Played', width: 'w-6', of: (r: StandingsEntry) => r.played },
  { short: 'W', full: 'Won', width: 'w-6', of: (r: StandingsEntry) => r.won },
  { short: 'D', full: 'Drawn', width: 'w-6', of: (r: StandingsEntry) => r.drawn },
  { short: 'L', full: 'Lost', width: 'w-6', of: (r: StandingsEntry) => r.lost },
  {
    short: 'GD',
    full: 'Goal difference',
    width: 'w-9',
    of: (r: StandingsEntry) => (r.goalDifference > 0 ? `+${r.goalDifference}` : r.goalDifference),
  },
  { short: 'Pts', full: 'Points', width: 'w-9', of: (r: StandingsEntry) => r.points },
];

/**
 * A league table sized for a phone. The number columns are fixed and narrow; the team's name gets
 * what's left, and wraps rather than being cut short.
 *
 * Rows arrive already sorted by the engine, so this never re-sorts. Team names link to the team's
 * page under `teamsAt`: the members' one, or on a public page the public one. Null leaves them as
 * words, for a club whose own page isn't public.
 */
export function StandingsTable({
  rows,
  teamsAt = '/teams',
}: {
  rows: StandingsEntry[];
  teamsAt?: '/teams' | '/t' | null;
}) {
  if (rows.length === 0) return null;
  return (
    <table className="w-full table-fixed text-sm">
      <thead>
        <tr className="text-ink-3 text-xs">
          <th scope="col" className="w-6 py-1 text-left font-normal">
            <span aria-hidden="true">#</span>
            <span className="sr-only">Position</span>
          </th>
          <th scope="col" className="py-1 text-left font-normal">
            Team
          </th>
          {COLUMNS.map((c) => (
            <th
              key={c.short}
              scope="col"
              title={c.full}
              className={`${c.width} py-1 text-right font-normal`}
            >
              <span aria-hidden="true">{c.short}</span>
              <span className="sr-only">{c.full}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.teamId} className="border-hairline border-t">
            <td className="tabnums text-ink-3 py-2">{i + 1}</td>
            <td className="text-ink-1 break-words py-2 pr-1 font-medium leading-tight">
              {teamsAt ? (
                <Link href={`${teamsAt}/${r.teamId}`} className="hover:underline">
                  {r.teamName}
                </Link>
              ) : (
                r.teamName
              )}
            </td>
            {COLUMNS.map((c) => (
              <td
                key={c.short}
                className={`tabnums py-2 text-right ${
                  c.short === 'Pts' ? 'text-ink-1 font-bold' : 'text-ink-2'
                }`}
              >
                {c.of(r)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
