import type { CompetitionFormat, Sport } from '@bleachers/types';

/**
 * A competition's format in words a parent uses: a round robin is a league. Other formats read as
 * their name (`KNOCKOUT` → `Knockout`); enum values are never shown raw.
 */
export function formatLabel(format: CompetitionFormat): string {
  return format === 'ROUND_ROBIN' ? 'League' : words(format);
}

export const sportLabel = (sport: Sport): string => words(sport);

function words(value: string): string {
  const spaced = value.toLowerCase().replace(/_/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
