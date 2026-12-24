import { describe, expect, it } from 'vitest';
import { byShirtNumber } from './roster';

const row = (name: string, jerseyNumber: string | null) => ({ jerseyNumber, player: { name } });

describe('byShirtNumber', () => {
  it('reads like a team sheet: numbers as numbers, then everyone without one by name', () => {
    const squad = [row('Zed', null), row('Ten', '10'), row('Ann', null), row('Two', '2')];
    expect([...squad].sort(byShirtNumber).map((r) => r.player.name)).toEqual([
      'Two',
      'Ten',
      'Ann',
      'Zed',
    ]);
  });
});
