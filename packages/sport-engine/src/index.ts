// Config layer
export * from './config/schema.js';
export { footballConfig } from './config/football.js';
export { getSportConfig, hasSportConfig, listSupportedSports } from './config/registry.js';

// Engine layer
export { evaluateExpression } from './engine/expr.js';
export { reduceMatch, scoreOf, scoringEventTypes } from './engine/reduce.js';
export { withFollowUps, type TimelineLine } from './engine/timeline.js';
export {
  getScoringButtons,
  getButtonGroups,
  getChainedPrompts,
  getEventType,
  isEventTypeAllowed,
  type ScoringButton,
} from './engine/buttons.js';
export { aggregatePlayerCareer, computeTeamStats, type TeamMatchResult } from './engine/career.js';
export {
  applyClockAction,
  canChangePeriodLength,
  canRecordInteractive,
  ClockTransitionError,
  deriveElapsedMs,
  formatMatchMinute,
  isBreak,
  maxPeriod,
  periodStartMs,
  periodTiming,
  type ClockActionInput,
  type MatchClockState,
  type MatchLifecycleStatus,
  type PeriodTiming,
} from './engine/clock.js';
export {
  computeStandings,
  type StandingsMatchResult,
  type StandingsRow,
} from './engine/standings.js';
