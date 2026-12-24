/**
 * Shirt-number order, the way a team sheet reads. Players without a number fall to the bottom
 * rather than sorting as zero, then alphabetically.
 *
 * Numbers are stored as strings so "00" and "007" survive, so compare them as numbers: as strings
 * "10" comes before "2". The schema guarantees 1–3 digits, so Number() is safe here.
 */
export function byShirtNumber(
  a: { jerseyNumber: string | null; player: { name: string } },
  b: { jerseyNumber: string | null; player: { name: string } },
): number {
  const an = a.jerseyNumber == null ? Number.POSITIVE_INFINITY : Number(a.jerseyNumber);
  const bn = b.jerseyNumber == null ? Number.POSITIVE_INFINITY : Number(b.jerseyNumber);
  return an === bn ? a.player.name.localeCompare(b.player.name) : an - bn;
}
