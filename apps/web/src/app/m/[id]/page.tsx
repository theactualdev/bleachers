import type { Metadata } from 'next';
import { getMatchCard } from '@/lib/match-card';
import { matchHeadline, matchPreviewDescription } from '@/lib/match-summary';
import { PublicMatchView } from './public-match';

type Params = { params: Promise<{ id: string }> };

/**
 * What a messaging app shows for a shared match link: the teams, the score and where the match
 * stands. The page itself renders in the browser, so without this a preview fetcher sees only
 * "Loading match…". The picture comes from `opengraph-image.tsx` beside this file.
 */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const card = await getMatchCard(id);
  if (!card) return { title: 'Match' };
  const title = matchHeadline(card);
  const description = matchPreviewDescription(card);
  return {
    title,
    description,
    openGraph: { type: 'website', siteName: 'Bleachers', locale: 'en_GB', title, description },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function PublicMatchPage({ params }: Params) {
  const { id } = await params;
  return <PublicMatchView id={id} />;
}
