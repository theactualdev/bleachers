import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { CompetitionFormat } from '@bleachers/types';
import { API_URL } from '@/lib/api-url';
import { formatLabel } from '@/lib/competition-format';
import {
  PublicMatchRow,
  TeamMark,
  type PublicMatchRowData,
  type PublicTeamMark,
} from '@/components/public-match-row';

interface PublicOrgProfile {
  org: { name: string; slug: string; logo: string | null };
  teams: (PublicTeamMark & { id: string })[];
  recentMatches: PublicMatchRowData[];
  /** Fixtures not yet played, soonest first. */
  upcomingMatches: PublicMatchRowData[];
  competitions: { id: string; name: string; format: CompetitionFormat }[];
}

// Cached per request: the metadata and the page both need it.
const getOrg = cache(async (slug: string): Promise<PublicOrgProfile | null> => {
  const res = await fetch(`${API_URL}/api/public/orgs/${slug}`, { cache: 'no-store' });
  if (!res.ok) return null;
  return res.json();
});

/** What a messaging app shows for a shared club link: the club's own name, not just "Bleachers". */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await getOrg(slug);
  if (!data) return { title: 'Club' };
  const title = data.org.name;
  const description = `Results, fixtures and teams for ${data.org.name}, on Bleachers.`;
  return {
    title,
    description,
    openGraph: { type: 'website', siteName: 'Bleachers', locale: 'en_GB', title, description },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function PublicOrgPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await getOrg(slug);
  if (!data) notFound();

  const { org, teams, recentMatches, upcomingMatches, competitions } = data;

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
        {org.logo ? (
          <img src={org.logo} alt="" className="h-14 w-14 shrink-0 rounded-full object-cover" />
        ) : (
          <div className="glass-strong font-display text-ink-1 flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-xl font-bold">
            {org.name.slice(0, 2).toUpperCase()}
          </div>
        )}
        <div className="min-w-0">
          <h1 className="font-display text-ink-1 break-words text-2xl font-bold tracking-tight">
            {org.name}
          </h1>
          <p className="text-ink-3 text-sm">
            {teams.length} {teams.length === 1 ? 'team' : 'teams'}
          </p>
        </div>
      </div>

      <section className="mt-5">
        <h2 className="text-eyebrow text-ink-3 mb-2 px-1">Teams</h2>
        {teams.length === 0 ? (
          <div className="glass rim rounded-xl px-5 py-8 text-center">
            <p className="text-ink-2 text-sm">No teams yet</p>
          </div>
        ) : (
          <div className="space-y-2">
            {teams.map((t) => (
              <Link
                key={t.id}
                href={`/t/${t.id}`}
                className="glass rim ease-spring flex items-center gap-3 rounded-xl p-3 transition-all duration-200 active:scale-[0.99]"
              >
                <TeamMark team={t} className="h-9 w-9" />
                <span className="text-ink-1 min-w-0 flex-1 break-words font-semibold">
                  {t.name}
                </span>
                <span className="text-ink-3 shrink-0 text-xs" aria-hidden="true">
                  Results ›
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {competitions.length > 0 && (
        <section className="mt-5">
          <h2 className="text-eyebrow text-ink-3 mb-2 px-1">Competitions</h2>
          <div className="space-y-2">
            {competitions.map((c) => (
              <Link
                key={c.id}
                href={`/c/${c.id}`}
                className="glass rim ease-spring flex items-center justify-between gap-3 rounded-xl p-3 transition-all duration-200 active:scale-[0.99]"
              >
                <span className="text-ink-1 truncate font-semibold">{c.name}</span>
                <span className="text-ink-3 shrink-0 text-xs" aria-hidden="true">
                  {formatLabel(c.format)} ›
                </span>
              </Link>
            ))}
          </div>
        </section>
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

      <section className="mt-5">
        <h2 className="text-eyebrow text-ink-3 mb-2 px-1">Recent matches</h2>
        {recentMatches.length === 0 ? (
          <div className="glass rim rounded-xl px-5 py-8 text-center">
            <p className="text-ink-2 text-sm">No matches yet</p>
          </div>
        ) : (
          <div className="space-y-2">
            {recentMatches.map((m) => (
              <PublicMatchRow key={m.id} match={m} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
