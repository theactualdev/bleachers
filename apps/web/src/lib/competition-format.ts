import type { CompetitionFormat } from '@bleachers/types';

/**
 * A competition's format in words a parent uses: a round robin is a league. Other formats read as
 * their name (`KNOCKOUT` → `Knockout`); enum values are never shown raw.
 */
export function formatLabel(format: CompetitionFormat): string {
  if (format === 'ROUND_ROBIN') return 'League';
  const words = format.toLowerCase().replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
