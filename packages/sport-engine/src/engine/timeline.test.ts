import { describe, expect, it } from 'vitest';
import { footballConfig } from '../config/football.js';
import { withFollowUps } from './timeline.js';

interface Row {
  id: string;
  type: string;
  side: 'HOME' | 'AWAY';
  period: number;
  clockMs: number;
}

const row = (id: string, type: string, seconds: number, over: Partial<Row> = {}): Row => ({
  id,
  type,
  side: 'HOME',
  period: 1,
  clockMs: seconds * 1000,
  ...over,
});

/** What each line shows, as "goal+assist" ids, in the order given back. */
const lines = (events: Row[]) =>
  withFollowUps(footballConfig, events).map((l) =>
    l.followUp ? `${l.event.id}+${l.followUp.id}` : l.event.id,
  );

describe('withFollowUps', () => {
  it('puts an assist with its goal, whichever way round the events come', () => {
    const goal = row('g', 'goal', 600);
    const assist = row('a', 'assist', 604);
    expect(lines([goal, assist])).toEqual(['g+a']);
    expect(lines([assist, goal])).toEqual(['g+a']);
  });

  it('pairs them when both landed on the same moment of the clock', () => {
    expect(lines([row('a', 'assist', 600), row('g', 'goal', 600)])).toEqual(['g+a']);
  });

  it('gives each assist to the latest goal before it that has none', () => {
    const events = [
      row('g1', 'goal', 600),
      row('a1', 'assist', 605),
      row('g2', 'goal', 640),
      row('a2', 'assist', 650),
      row('g3', 'goal', 700),
    ];
    expect(lines(events)).toEqual(['g1+a1', 'g2+a2', 'g3']);
  });

  it('never crosses sides, halves, or a card', () => {
    const assist = row('a', 'assist', 605);
    expect(lines([row('g', 'goal', 600, { side: 'AWAY' }), assist])).toEqual(['g', 'a']);
    expect(lines([row('g', 'goal', 600, { period: 2 }), assist])).toEqual(['g', 'a']);
    expect(lines([row('c', 'yellow_card', 600), assist])).toEqual(['c', 'a']);
    // An own goal is the other side's doing: nobody assists it.
    expect(lines([row('o', 'own_goal', 600), assist])).toEqual(['o', 'a']);
  });

  it('leaves an assist on its own line when its goal is gone or long past', () => {
    expect(lines([row('a', 'assist', 605)])).toEqual(['a']);
    expect(lines([row('g', 'goal', 600), row('a', 'assist', 600 + 121)])).toEqual(['g', 'a']);
    expect(lines([row('a', 'assist', 590), row('g', 'goal', 600)])).toEqual(['a', 'g']);
  });

  it('keeps the order it was given', () => {
    const newestFirst = [
      row('c', 'red_card', 900),
      row('a', 'assist', 605),
      row('g', 'goal', 600),
      row('y', 'yellow_card', 300),
    ];
    expect(lines(newestFirst)).toEqual(['c', 'g+a', 'y']);
  });
});
