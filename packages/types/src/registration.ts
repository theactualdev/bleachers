import { z } from 'zod';
import { JerseyNumberSchema, TeamColorsSchema } from './common.js';

const PhotoSchema = z.string().url().nullable().or(z.string().startsWith('data:').nullable());

export const RegisterTeamPlayerSchema = z.object({
  name: z.string().min(1).max(120),
  jerseyNumber: JerseyNumberSchema.optional(),
  photo: PhotoSchema.optional(),
});

/** The most players that can be added in one go. */
export const MAX_SQUAD = 40;

export const RegisterTeamSchema = z.object({
  name: z.string().min(1).max(120),
  colors: TeamColorsSchema,
  logo: PhotoSchema.optional(),
  players: z.array(RegisterTeamPlayerSchema).max(MAX_SQUAD).default([]),
});
export type RegisterTeamInput = z.infer<typeof RegisterTeamSchema>;

export const CreateTeamPlayerSchema = RegisterTeamPlayerSchema;
export type CreateTeamPlayerInput = z.infer<typeof CreateTeamPlayerSchema>;

/** A whole list of brand-new players for a team that already exists. */
export const CreateTeamPlayersSchema = z.object({
  players: z.array(RegisterTeamPlayerSchema).min(1).max(MAX_SQUAD),
});
export type CreateTeamPlayersInput = z.infer<typeof CreateTeamPlayersSchema>;
