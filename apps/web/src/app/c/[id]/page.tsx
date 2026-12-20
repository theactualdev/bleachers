import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { CompetitionFormat, StandingsEntry, TopScorer } from '@bleachers/types';
import { API_URL } from '@/lib/api-url';
import { formatLabel } from '@/lib/competition-format';
import { PublicMatchRow, type PublicMatchRowData } from '@/components/public-match-row';
import { StandingsTable } from '@/components/standings-table';

interface PublicCompetition {
  competition: { id: string; name: string; format: CompetitionFormat };
  club: { name: string; slug: string | null };
  standings: StandingsEntry[];
  topScorers: TopScorer[];
  matches: PublicMatchRowData[];
}

// Cached per request: the metadata and the page both need it.
const getCompetition = cache(async (id: string): Promise<PublicCompetition | null> => {
  const res = await fetch(`${API_URL}/api/public/competitions/${id}`, { cache: 'no-store' });
  if (!res.ok) return null;
  return res.json();
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const data = await getCompetition((await params).id);
  if (!data) return { title: 'Competition' };
  const title = data.competition.name;
  const description = `The table, top scorers and results for ${title}, ${data.club.name}. On Bleachers.`;
  return {
    title,
    description,
    openGraph: { type: 'website', siteName: 'Bleachers', locale: 'en_GB', title, description },
    twitter: { card: 'summary_large_image', title, description },
  };
}

/** How many scorers a parent scrolls through before it stops being a leaderboard. */
const SCORERS_SHOWN = 10;

/**
 * A competition's public page: the table, top scorers, fixtures and results, for anyone with the
 * link and no account. The club's public page and each of its matches' pages link here.
 */
export default async function PublicCompetitionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const data = await getCompetition((await params).id);
  if (!data) notFound();

  const { competition, club, standings, topScorers, matches } = data;
  const isLeague = competition.format === 'ROUND_ROBIN';
  // Same split as the members' page: anything still to come or in play is a fixture, soonest
  // first; anything finished is a result, latest first (the order the API sends).
  const fixtures = matches
    .filter((m) => m.status === 'SCHEDULED' || m.status === 'LIVE' || m.status === 'PAUSED')
    .reverse();
  const results = matches.filter((m) => m.status === 'COMPLETED' || m.status === 'ABANDONED');

  return (
    <div className="mx-auto max-w-2xl px-4 py-5">
      <header className="mb-4 flex items-center justify-between">
        <span className="font-display text-ink-1 text-lg font-bold uppercase tracking-tight">
          Bleachers
        </span>
        <Link href="/" className="text-ink-3 text-sm hover:underline">
          Open Bleachers
        </Link>
      </header>

      <div className="glass rim rounded-xl p-5">
        <h1 className="font-display text-ink-1 text-2xl font-bold tracking-tight">
          {competition.name}
        </h1>
        <p className="text-ink-3 text-sm">
          {formatLabel(competition.format)} ·{' '}
          {club.slug ? (
            <Link href={`/o/${club.slug}`} className="hover:underline">
              {club.name}
            </Link>
          ) : (
            club.name
          )}
        </p>
      </div>

      {isLeague && (
        <section aria-labelledby="table-heading" className="glass rim mt-5 rounded-xl p-4">
          <h2 id="table-heading" className="text-eyebrow text-ink-3 mb-2">
            Table
          </h2>
          {standings.length > 0 ? (
            <StandingsTable rows={standings} linkTeams={false} />
          ) : (
            <p className="text-ink-3 text-sm">
              The table fills in as matches finish. Nothing has been played yet.
            </p>
          )}
        </section>
      )}

      {topScorers.length > 0 && (
        <section aria-labelledby="scorers-heading" className="glass rim mt-5 rounded-xl p-4">
          <h2 id="scorers-heading" className="text-eyebrow text-ink-3 mb-2">
            Top scorers
          </h2>
          <ol className="flex flex-col">
            {topScorers.slice(0, SCORERS_SHOWN).map((s, i) => (
              <li
                key={s.playerId}
                className="border-hairline flex items-center gap-3 border-t py-2 first:border-0"
              >
                <span className="tabnums text-ink-3 w-6 text-sm">{i + 1}</span>
                <span className="text-ink-1 flex-1 truncate text-sm font-medium">
                  {s.playerName}
                </span>
                <span className="font-display tabnums text-ink-1 text-base">
                  {s.goals}
                  <span className="sr-only"> {s.goals === 1 ? 'goal' : 'goals'}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {fixtures.length > 0 && (
        <section className="mt-5">
          <h2 className="text-eyebrow text-ink-3 mb-2 px-1">Fixtures</h2>
          <div className="space-y-2">
            {fixtures.map((m) => (
              <PublicMatchRow key={m.id} match={m} />
            ))}
          </div>
        </section>
      )}

      {results.length > 0 && (
        <section className="mt-5">
          <h2 className="text-eyebrow text-ink-3 mb-2 px-1">Results</h2>
          <div className="space-y-2">
            {results.map((m) => (
              <PublicMatchRow key={m.id} match={m} />
            ))}
          </div>
        </section>
      )}

      {matches.length === 0 && (
        <div className="glass rim mt-5 rounded-xl px-5 py-8 text-center">
          <p className="text-ink-2 text-sm">No matches yet</p>
        </div>
      )}

      <div className="text-ink-3 mt-5 flex items-center justify-center text-sm">
        <Link className="hover:underline" href="/">
          Open Bleachers
        </Link>
      </div>
    </div>
  );
}
