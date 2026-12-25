/** A team a player is on, and what they wear for it. */
export interface PlayerTeam {
  team: { id: string; name: string };
  jerseyNumber: string | null;
}

/** As typed on a phone in a hurry: no capitals, accents or apostrophes. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/['’‘`]/g, '')
    .toLowerCase();

/**
 * The players a search finds: every word typed has to be in their name or a team they play for, or
 * be their shirt number ("raya 7"). `#7` is the number and nothing else.
 */
export function searchPlayers<P extends { id: string; name: string }>(
  players: readonly P[],
  teams: ReadonlyMap<string, readonly PlayerTeam[]>,
  query: string,
): P[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return players.filter((p) => {
    const theirs = teams.get(p.id) ?? [];
    const names = [p.name, ...theirs.map((t) => t.team.name)].map(plain);
    return words.every((word) => {
      const number = word.replace(/^#/, '');
      if (theirs.some((t) => t.jerseyNumber === number)) return true;
      return !word.startsWith('#') && names.some((n) => n.includes(word));
    });
  });
}

/** Who a player turns out for: "Harbour U12 #7 · Harbour U14". */
export function teamsLine(teams: readonly PlayerTeam[]): string {
  if (teams.length === 0) return 'No team yet';
  return teams
    .map(({ team, jerseyNumber }) => (jerseyNumber ? `${team.name} #${jerseyNumber}` : team.name))
    .join(' · ');
}
