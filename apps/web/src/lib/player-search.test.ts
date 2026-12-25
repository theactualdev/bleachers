import { describe, expect, it } from 'vitest';
import { searchPlayers, teamsLine, type PlayerTeam } from './player-search';

const players = [
  { id: 'ade', name: 'Adé Bello' },
  { id: 'chidi', name: 'Chidi Okafor' },
  { id: 'sean', name: 'Seán O’Neil' },
  { id: 'tunde', name: 'Tunde Bakare' },
];
const on = (name: string, jerseyNumber: string | null = null): PlayerTeam => ({
  team: { id: name, name },
  jerseyNumber,
});
const teams = new Map<string, PlayerTeam[]>([
  ['ade', [on('Harbour U12', '7'), on('Harbour U14')]],
  ['chidi', [on('Harbour U12', '12')]],
  ['sean', [on('Raya Juniors', '7')]],
]);
const find = (query: string) => searchPlayers(players, teams, query).map((p) => p.id);

describe('searchPlayers', () => {
  it('gives everyone back until something is typed', () => {
    expect(find('')).toEqual(['ade', 'chidi', 'sean', 'tunde']);
    expect(find('   ')).toHaveLength(4);
  });

  it('finds part of a name, whatever the capitals', () => {
    expect(find('OKA')).toEqual(['chidi']);
    expect(find('bello ad')).toEqual(['ade']);
  });

  it('doesn’t need the accents or the apostrophe', () => {
    expect(find('ade')).toEqual(['ade']);
    expect(find('sean oneil')).toEqual(['sean']);
    expect(find("o'neil")).toEqual(['sean']);
  });

  it('finds a team’s players', () => {
    expect(find('raya')).toEqual(['sean']);
    expect(find('u12')).toEqual(['ade', 'chidi']);
  });

  it('finds a shirt number, on its own or with a team', () => {
    expect(find('#7')).toEqual(['ade', 'sean']);
    expect(find('7')).toEqual(['ade', 'sean']);
    expect(find('raya 7')).toEqual(['sean']);
    // The whole number: 1 isn't 12.
    expect(find('#1')).toEqual([]);
  });

  it('finds nobody when nothing fits', () => {
    expect(find('zzz')).toEqual([]);
  });
});

describe('teamsLine', () => {
  it('names each team, with the shirt number when there is one', () => {
    expect(teamsLine(teams.get('ade')!)).toBe('Harbour U12 #7 · Harbour U14');
    expect(teamsLine([])).toBe('No team yet');
  });
});
