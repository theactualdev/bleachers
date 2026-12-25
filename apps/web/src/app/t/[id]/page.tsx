import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { TeamStats } from '@bleachers/types';
import { API_URL } from '@/lib/api-url';
import {
  PublicMatchRow,
  TeamMark,
  type PublicMatchRowData,
  type PublicTeamMark,
} from '@/components/public-match-row';
import { SeasonRecord } from '@/components/season-record';

interface PublicTeam {
  team: PublicTeamMark & { id: string };
  club: { name: string; slug: string };
  record: TeamStats;
  recentMatches: PublicMatchRowData[];
  /** Fixtures not yet played, soonest first. */
  upcomingMatches: PublicMatchRowData[];
}

// Cached per request: the metadata and the page both need it.
const getTeam = cache(async (id: string): Promise<PublicTeam | null> => {
  const res = await fetch(`${API_URL}/api/public/teams/${id}`, { cache: 'no-store' });
  if (!res.ok) return null;
  return res.json();
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const data = await getTeam((await params).id);
  if (!data) return { title: 'Team' };
  const title = data.team.name;
  const description = `Results and fixtures for ${title}, ${data.club.name}. On Bleachers.`;
  return {
    title,
    description,
    openGraph: { type: 'website', siteName: 'Bleachers', locale: 'en_GB', title, description },
    twitter: { card: 'summary_large_image', title, description },
  };
}

/**
 * A team's public page: how it's done, what's next and its results, for anyone with the link and no
 * account. Reached from the club's public page, and only there while that page is public. It names
 * no players: most of these teams are children, and the squad is the club's to share.
 */
export default async function PublicTeamPage({ params }: { params: Promise<{ id: string }> }) {
  const data = await getTeam((await params).id);
  if (!data) notFound();

  const { team, club, record, recentMatches, upcomingMatches } = data;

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

      <div className="glass rim flex items-center gap-4 rounded-xl p-5">
        <TeamMark team={team} className="h-14 w-14" />
        <div className="min-w-0">
          <h1 className="font-display text-ink-1 break-words text-2xl font-bold tracking-tight">
            {team.name}
          </h1>
          <Link href={`/o/${club.slug}`} className="text-ink-3 text-sm hover:underline">
            {club.name}
          </Link>
        </div>
      </div>

      {record.played > 0 && (
        <div className="mt-5">
          <SeasonRecord title="Record" stats={record} />
        </div>
      )}

      {upcomingMatches.length > 0 && (
        <section className="mt-5">
          <h2 className="text-eyebrow text-ink-3 mb-2 px-1">Coming up</h2>
          <div className="space-y-2">
            {upcomingMatches.map((m) => (
              <PublicMatchRow key={m.id} match={m} />
            ))}
          </div>
        </section>
      )}

      {recentMatches.length > 0 && (
        <section className="mt-5">
          <h2 className="text-eyebrow text-ink-3 mb-2 px-1">Recent matches</h2>
          <div className="space-y-2">
            {recentMatches.map((m) => (
              <PublicMatchRow key={m.id} match={m} />
            ))}
          </div>
        </section>
      )}

      {recentMatches.length === 0 && upcomingMatches.length === 0 && (
        <div className="glass rim mt-5 rounded-xl px-5 py-8 text-center">
          <p className="text-ink-2 text-sm">No matches yet</p>
        </div>
      )}
    </div>
  );
}
