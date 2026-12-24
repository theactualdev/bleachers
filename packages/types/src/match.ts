import { z } from 'zod';
import { IdSchema, JerseyNumberSchema } from './common.js';
import { MatchSideSchema, MatchStatusSchema, SportSchema, StatTierSchema } from './enums.js';

export const MatchSchema = z.object({
  id: IdSchema,
  sport: SportSchema,
  homeTeamId: IdSchema,
  awayTeamId: IdSchema,
  venue: z.string().max(200).nullable(),
  /** Scheduled/kickoff datetime. */
  scheduledAt: z.string().datetime({ offset: true }),
  status: MatchStatusSchema,
  statTier: StatTierSchema,
  /** Clock: wall-clock start of the current running span, null while stopped. */
  periodStartedAt: z.string().datetime({ offset: true }).nullable(),
  /** Clock: milliseconds banked while stopped. Elapsed = banked + (now - periodStartedAt). */
  pausedElapsedMs: z.number().int().min(0),
  currentPeriod: z.number().int().min(1),
  /** How long each half lasts, in ms: the match's own, since youth halves are often shorter. */
  periodLengthMs: z.number().int().min(0),
  /** Optional link to a competition — matches exist independently of competitions. */
  competitionId: IdSchema.nullable(),
  createdById: IdSchema,
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type Match = z.infer<typeof MatchSchema>;

/** A lineup row: a player fielded for one side of a match. */
export const MatchLineupSchema = z.object({
  id: IdSchema,
  matchId: IdSchema,
  side: MatchSideSchema,
  playerId: IdSchema,
  isStarter: z.boolean(),
  /** Overrides the roster jersey number for this match only. */
  jerseyNumberOverride: JerseyNumberSchema,
  createdAt: z.string().datetime({ offset: true }),
});
export type MatchLineup = z.infer<typeof MatchLineupSchema>;

const MINUTE_MS = 60_000;

/** A half length a scorer can choose: whole minutes, from 5 to 60. */
export const PeriodLengthMsSchema = z
  .number()
  .int()
  .min(5 * MINUTE_MS)
  .max(60 * MINUTE_MS)
  .refine((ms) => ms % MINUTE_MS === 0, { message: 'Half length must be whole minutes' });

// ─── Creation flow (choose sport → teams → lineups → tier → schedule/start) ─────

export const LineupSelectionSchema = z.object({
  playerId: IdSchema,
  isStarter: z.boolean().default(true),
  jerseyNumberOverride: JerseyNumberSchema.optional(),
});
export type LineupSelection = z.infer<typeof LineupSelectionSchema>;

/**
 * Single-call match creation, sized for the "<30 second" flow. Teams and players must already
 * exist (they can be created inline via their own endpoints first). `startNow` transitions the
 * match straight to LIVE.
 */
export const CreateMatchSchema = z
  .object({
    /**
     * Picked by the phone, like an event's id, so asking again after a lost answer gives back the
     * match already made instead of a second one. Left out, the server picks it.
     */
    id: IdSchema.optional(),
    sport: SportSchema,
    homeTeamId: IdSchema,
    awayTeamId: IdSchema,
    venue: z.string().max(200).optional(),
    scheduledAt: z.string().datetime({ offset: true }).optional(),
    statTier: StatTierSchema.default('BASIC'),
    /** Left out, the sport's own half length applies (45 minutes for football). */
    periodLengthMs: PeriodLengthMsSchema.optional(),
    competitionId: IdSchema.optional(),
    startNow: z.boolean().default(false),
    homeLineup: z.array(LineupSelectionSchema).default([]),
    awayLineup: z.array(LineupSelectionSchema).default([]),
  })
  .refine((m) => m.homeTeamId !== m.awayTeamId, {
    message: 'Home and away teams must differ',
    path: ['awayTeamId'],
  });
export type CreateMatchInput = z.infer<typeof CreateMatchSchema>;

export const UpdateMatchSchema = z.object({
  /** Blank or null clears it. */
  venue: z.string().max(200).nullable().optional(),
  scheduledAt: z.string().datetime({ offset: true }).optional(),
  /** Only until the first half is over: see `canChangePeriodLength`. */
  periodLengthMs: PeriodLengthMsSchema.optional(),
  status: MatchStatusSchema.optional(),
  statTier: StatTierSchema.optional(),
  competitionId: IdSchema.nullable().optional(),
});
export type UpdateMatchInput = z.infer<typeof UpdateMatchSchema>;

// ─── Lifecycle / clock transitions (POST /api/matches/:id/clock) ─────────────

export const ClockActionSchema = z
  .object({
    action: z.enum(['KICKOFF', 'PAUSE', 'RESUME', 'END_PERIOD', 'END', 'ABANDON', 'SET_PERIOD']),
    period: z.number().int().min(1).max(12).optional(),
    /**
     * How long ago the scorer made this change, by their own clock. Set when it waited in the
     * offline queue: the server applies it at that moment, not when it arrived. Measured on one
     * device's clock, so it holds even when that clock is set wrong.
     */
    ageMs: z
      .number()
      .int()
      .min(0)
      .max(24 * 60 * MINUTE_MS)
      .optional(),
  })
  .refine((a) => a.action !== 'SET_PERIOD' || a.period !== undefined, {
    message: 'period is required for SET_PERIOD',
  });
export type ClockActionRequest = z.infer<typeof ClockActionSchema>;
