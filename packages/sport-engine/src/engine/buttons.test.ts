import { describe, expect, it } from 'vitest';
import { footballConfig } from '../config/football.js';
import {
  getButtonGroups,
  getChainedPrompts,
  getScoringButtons,
  isEventTypeAllowed,
} from './buttons.js';

describe('button/config helpers', () => {
  it('returns only basic buttons for the BASIC tier', () => {
    const buttons = getScoringButtons(footballConfig, 'BASIC');
    const ids = new Set(buttons.map((b) => b.eventType.id));
    expect(ids.has('goal')).toBe(true);
    expect(ids.has('shot')).toBe(false); // advanced
  });

  it('returns advanced buttons for the ADVANCED tier', () => {
    const buttons = getScoringButtons(footballConfig, 'ADVANCED');
    const ids = new Set(buttons.map((b) => b.eventType.id));
    expect(ids.has('goal')).toBe(true);
    expect(ids.has('shot')).toBe(true);
  });

  it('exposes goal → assist as a chained prompt', () => {
    const prompts = getChainedPrompts(footballConfig, 'goal');
    expect(prompts).toHaveLength(1);
    expect(prompts[0]!.recordsEventType).toBe('assist');
    expect(prompts[0]!.optional).toBe(true);
  });

  it('groups buttons for layout', () => {
    const groups = getButtonGroups(footballConfig, 'BASIC');
    expect(groups.find((g) => g.id === 'scoring')?.buttons.map((b) => b.id)).toEqual([
      'goal',
      'own_goal',
    ]);
  });

  it('offers a team only what makes sense without naming a player', () => {
    for (const tier of ['BASIC', 'ADVANCED'] as const) {
      const ids = (forTeam: boolean) =>
        getButtonGroups(footballConfig, tier, { forTeam }).flatMap((g) =>
          g.buttons.map((b) => b.id),
        );
      expect(ids(false)).toEqual(expect.arrayContaining(['goal', 'assist', 'substitution']));
      expect(ids(true)).toEqual(expect.arrayContaining(['goal', 'own_goal', 'yellow_card']));
      expect(ids(true)).not.toContain('assist');
      expect(ids(true)).not.toContain('substitution');
    }
    // No heading left over with nothing under it.
    const groups = getButtonGroups(footballConfig, 'BASIC', { forTeam: true });
    expect(groups.map((g) => g.id)).toEqual(['scoring', 'discipline']);
  });

  it('gates advanced event types out of basic matches', () => {
    expect(isEventTypeAllowed(footballConfig, 'shot', 'BASIC')).toBe(false);
    expect(isEventTypeAllowed(footballConfig, 'shot', 'ADVANCED')).toBe(true);
    expect(isEventTypeAllowed(footballConfig, 'goal', 'BASIC')).toBe(true);
    expect(isEventTypeAllowed(footballConfig, 'nonexistent', 'ADVANCED')).toBe(false);
  });
});
