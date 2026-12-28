'use client';

import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Competition,
  CreateCompetitionInput,
  CreateMatchInput,
  CreateTeamPlayerInput,
  CreateTeamPlayersInput,
  Match,
  MatchEvent,
  MatchLineup,
  MatchStats,
  MembershipInfo,
  Player,
  PlayerCareerStats,
  PlayerMatchLogEntry,
  RegisterTeamInput,
  RosterEntryWithPlayer,
  StandingsEntry,
  Team,
  TeamStats,
  TopScorer,
  UpdateCompetitionInput,
  UpdateMatchInput,
  UpdatePlayerInput,
  UpdateTeamInput,
} from '@bleachers/types';
import type { SportConfig } from '@bleachers/sport-engine';
import { apiDelete, apiGet, apiPatch, apiPost, API_URL, ApiError, isMatchGone } from './api';
import { supabase } from './supabase';
import { useKeep } from './offline/kept';
import { useActiveOrgId, useOrgStore } from './org-store';
import type { PlayerTeam } from './player-search';
import { isInPlay } from './match-clock';

export type MatchWithTeams = Match & {
  homeTeam: Team;
  awayTeam: Team;
  /** [home, away], in lists. Missing from a server older than this, and from a match on its own. */
  score?: [number, number];
};
type MatchDetail = MatchWithTeams & { lineups: MatchLineup[] };

// ── Current user / org bootstrap ────────────────────────────────────────────
export interface Me extends Record<string, unknown> {
  id: string;
  email: string | null;
  memberships: MembershipInfo[];
}

export function useMe() {
  const setMemberships = useOrgStore((s) => s.setMemberships);
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const me = await apiGet<Me>('/api/me');
      // One that lands just after signing out must not put the club back on the phone.
      const { data } = await supabase.auth.getSession();
      if (data.session) setMemberships(me.memberships);
      return me;
    },
  });
}

// ── Media ────────────────────────────────────────────────────────────────────
/**
 * Uploads an image blob to `/api/media/upload` and resolves the public URL.
 * Can't reuse `api()` — multipart bodies must NOT set a `Content-Type` header
 * (the browser attaches the multipart boundary itself) — so this mirrors the
 * auth/org header pattern from `api.ts` inline.
 */
export function useUploadImage() {
  return useMutation({
    mutationFn: async (file: Blob): Promise<{ url: string }> => {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const activeOrgId = useOrgStore.getState().activeOrgId;

      const body = new FormData();
      body.append('file', file);

      const res = await fetch(`${API_URL}/api/media/upload`, {
        method: 'POST',
        body,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(activeOrgId ? { 'X-Organization-Id': activeOrgId } : {}),
        },
      });

      if (!res.ok) {
        let responseBody: unknown;
        try {
          responseBody = await res.json();
        } catch {
          responseBody = await res.text().catch(() => undefined);
        }
        const message =
          (responseBody as { message?: string })?.message ?? `Upload failed (${res.status})`;
        throw new ApiError(res.status, message, responseBody);
      }

      return (await res.json()) as { url: string };
    },
  });
}

// ── Players ──────────────────────────────────────────────────────────────────
export const usePlayers = () => {
  const orgId = useActiveOrgId();
  const query = useQuery({
    queryKey: ['players', orgId],
    queryFn: () => apiGet<Player[]>('/api/players'),
    enabled: !!orgId,
  });
  useKeep(['players', orgId], query.data, query.dataUpdatedAt);
  return query;
};

export const usePlayerCareer = (id: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['player-career', orgId, id],
    queryFn: () => apiGet<PlayerCareerStats>(`/api/players/${id}/career`),
    enabled: !!id && !!orgId,
  });
};

// ── Teams ────────────────────────────────────────────────────────────────────
export const useTeams = () => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['teams', orgId],
    queryFn: () => apiGet<Team[]>('/api/teams'),
    enabled: !!orgId,
  });
};

/**
 * Composite registration: creates the team, its team-born players, and their
 * roster entries in one server round-trip. No optimistic update — unlike
 * `useCreateTeam` there's no single "shape" to fake ahead of a roster of
 * unknown size, so we just wait for the transaction and invalidate.
 */
export function useRegisterTeam() {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: RegisterTeamInput) =>
      apiPost<{ team: Team; roster: RosterEntryWithPlayer[] }>('/api/teams/register', input),
    onSuccess: ({ team }) => {
      qc.invalidateQueries({ queryKey: ['teams', orgId] });
      qc.invalidateQueries({ queryKey: ['players', orgId] });
      qc.invalidateQueries({ queryKey: ['roster', orgId, team.id] });
    },
  });
}

export const useRoster = (teamId: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['roster', orgId, teamId],
    queryFn: () => apiGet<RosterEntryWithPlayer[]>(`/api/teams/${teamId}/roster`),
    enabled: !!teamId && !!orgId,
  });
};

/**
 * Which teams each player is on, and their number there, built from the (cached, shared) per-team
 * roster queries. `complete` once every squad is in: until then, a player missing from the map may
 * just not have loaded, and can't be called teamless.
 */
export function useTeamMemberships(): { byPlayer: Map<string, PlayerTeam[]>; complete: boolean } {
  const orgId = useActiveOrgId();
  const { data: teams } = useTeams();
  const rosters = useQueries({
    queries: (teams ?? []).map((t) => ({
      queryKey: ['roster', orgId, t.id],
      queryFn: () => apiGet<RosterEntryWithPlayer[]>(`/api/teams/${t.id}/roster`),
      enabled: !!t.id && !!orgId,
    })),
  });

  const byPlayer = new Map<string, PlayerTeam[]>();
  (teams ?? []).forEach((team, i) => {
    for (const entry of rosters[i]?.data ?? []) {
      const list = byPlayer.get(entry.playerId) ?? [];
      list.push({ team, jerseyNumber: entry.jerseyNumber });
      byPlayer.set(entry.playerId, list);
    }
  });
  return { byPlayer, complete: !!teams && rosters.every((r) => r.data !== undefined) };
}

export function useAddToRoster(teamId: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: { playerId: string; jerseyNumber?: string | null }) =>
      apiPost<RosterEntryWithPlayer>(`/api/teams/${teamId}/roster`, input),
    // Optimistically drop the player into the roster so the UI responds instantly.
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: ['roster', orgId, teamId] });
      const previous = qc.getQueryData<RosterEntryWithPlayer[]>(['roster', orgId, teamId]);
      const player = qc
        .getQueryData<Player[]>(['players', orgId])
        ?.find((p) => p.id === input.playerId);
      if (player) {
        const optimistic: RosterEntryWithPlayer = {
          id: `optimistic-${input.playerId}`,
          teamId,
          playerId: input.playerId,
          jerseyNumber: input.jerseyNumber ?? null,
          createdAt: new Date().toISOString(),
          player,
        };
        qc.setQueryData<RosterEntryWithPlayer[]>(['roster', orgId, teamId], (old) => [
          ...(old ?? []),
          optimistic,
        ]);
      }
      return { previous };
    },
    onError: (_e, _input, ctx) => {
      if (ctx?.previous) qc.setQueryData(['roster', orgId, teamId], ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['roster', orgId, teamId] }),
  });
}

/**
 * Creates a brand-new team-born player and rosters them in one call — the
 * "New player" mini-form on the team page. No optimistic update (mirrors
 * `useRegisterTeam`'s reasoning: we don't want to fake a player id ahead of
 * the round-trip), just invalidate both the roster and the org-wide players
 * list once the server confirms.
 */
export function useCreateTeamPlayer(teamId: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: CreateTeamPlayerInput) =>
      apiPost<RosterEntryWithPlayer>(`/api/teams/${teamId}/players`, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['roster', orgId, teamId] });
      qc.invalidateQueries({ queryKey: ['players', orgId] });
    },
  });
}

/** `useCreateTeamPlayer` for a pasted list of them. */
export function useCreateTeamPlayers(teamId: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: CreateTeamPlayersInput) =>
      apiPost<RosterEntryWithPlayer[]>(`/api/teams/${teamId}/players/bulk`, input),
    // After a failure too: if only the answer was lost, they're on the team. But a failure doesn't
    // wait for this before it's shown, as on a poor signal it takes a while.
    onSettled: (_added, error) => {
      const refreshed = Promise.all([
        qc.invalidateQueries({ queryKey: ['roster', orgId, teamId] }),
        qc.invalidateQueries({ queryKey: ['players', orgId] }),
      ]);
      return error ? undefined : refreshed;
    },
  });
}

// ── Edits ────────────────────────────────────────────────────────────────────
// Team, player and competition names show up across many screens (match cards, timelines, tables,
// top scorers), so an edit refreshes those lists org-wide rather than tracking every place by id.

export function useUpdateTeam(teamId: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: UpdateTeamInput) => apiPatch<Team>(`/api/teams/${teamId}`, input),
    onSuccess: (team) => {
      qc.setQueryData<Team[]>(['teams', orgId], (old) =>
        old?.map((t) => (t.id === team.id ? team : t)),
      );
      for (const key of ['teams', 'matches', 'match', 'standings', 'top-scorers']) {
        qc.invalidateQueries({ queryKey: [key, orgId] });
      }
    },
  });
}

/** Sets or clears (`null`) a player's shirt number on this team. */
export function useSetJerseyNumber(teamId: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: { playerId: string; jerseyNumber: string | null }) =>
      apiPost<RosterEntryWithPlayer>(`/api/teams/${teamId}/roster`, input),
    onSuccess: (entry) => {
      qc.setQueryData<RosterEntryWithPlayer[]>(['roster', orgId, teamId], (old) =>
        old?.map((r) => (r.playerId === entry.playerId ? entry : r)),
      );
      qc.invalidateQueries({ queryKey: ['roster', orgId, teamId] });
    },
  });
}

/** Takes a player off this team. The player, their past matches and their stats all stay. */
export function useRemoveFromRoster(teamId: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (playerId: string) =>
      apiDelete<{ removed: true }>(`/api/teams/${teamId}/roster/${playerId}`),
    onSuccess: (_res, playerId) => {
      qc.setQueryData<RosterEntryWithPlayer[]>(['roster', orgId, teamId], (old) =>
        old?.filter((r) => r.playerId !== playerId),
      );
      qc.invalidateQueries({ queryKey: ['roster', orgId, teamId] });
    },
  });
}

export function useUpdatePlayer(playerId: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: UpdatePlayerInput) => apiPatch<Player>(`/api/players/${playerId}`, input),
    onSuccess: (player) => {
      qc.setQueryData<Player[]>(['players', orgId], (old) =>
        old?.map((p) => (p.id === player.id ? player : p)),
      );
      // Every roster embeds its players, so all of them, not only one team's.
      for (const key of ['players', 'roster', 'top-scorers', 'player-career']) {
        qc.invalidateQueries({ queryKey: [key, orgId] });
      }
    },
  });
}

/** Season W/D/L, goals and form for one team. Counts COMPLETED matches only. */
export const useTeamStats = (teamId: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['team-stats', orgId, teamId],
    queryFn: () => apiGet<TeamStats>(`/api/teams/${teamId}/stats`),
    enabled: !!teamId && !!orgId,
  });
};

/** A player's per-match log, newest first. */
export const usePlayerMatches = (playerId: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['player-matches', orgId, playerId],
    queryFn: () => apiGet<PlayerMatchLogEntry[]>(`/api/players/${playerId}/matches`),
    enabled: !!playerId && !!orgId,
  });
};

// ── Matches ──────────────────────────────────────────────────────────────────
export const useMatches = () => {
  const orgId = useActiveOrgId();
  const query = useQuery({
    queryKey: ['matches', orgId],
    queryFn: () => apiGet<MatchWithTeams[]>('/api/matches'),
    enabled: !!orgId,
    // Live-by-default for viewers: poll unconditionally so a viewer sitting on the
    // dashboard sees a match go live without touching anything. Deliberately NOT
    // gated on the cached data containing a LIVE match — that gate can never turn
    // itself back on: React Query tears the interval down the moment the predicate
    // returns false and only re-evaluates it on a query update, and the app disables
    // `refetchOnWindowFocus`, so nothing would ever refetch to reveal the kickoff (or
    // a resume after half time). React Query already skips the fetch while the tab is
    // unfocused, so an idle viewer costs nothing.
    refetchInterval: 15_000,
  });
  useKeep(['matches', orgId], query.data, query.dataUpdatedAt);
  return query;
};

/** Keeps a list's scores moving while one of its matches is being played. */
const whileInPlay = (query: { state: { data?: MatchWithTeams[] } }) =>
  query.state.data?.some((m) => isInPlay(m.status)) ? 15_000 : false;

/** Matches involving one team, for the club page. Same org scope as useMatches. */
export const useTeamMatches = (teamId: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['matches', orgId, 'team', teamId],
    queryFn: () => apiGet<MatchWithTeams[]>(`/api/matches?teamId=${teamId}`),
    enabled: !!teamId && !!orgId,
    refetchInterval: whileInPlay,
  });
};

export const useMatch = (id: string, opts?: { refetchMs?: number }) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['match', orgId, id],
    queryFn: () => apiGet<MatchDetail>(`/api/matches/${id}`),
    enabled: !!id && !!orgId,
    // Deleted is final, so stop asking.
    refetchInterval: (q) => (isMatchGone(q.state.error) ? false : (opts?.refetchMs ?? false)),
  });
};

export function useCreateMatch() {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    // Fails at once with no signal. Left paused, the match would kick off by itself on reconnecting.
    networkMode: 'always',
    mutationFn: (input: CreateMatchInput) => apiPost<MatchDetail>('/api/matches', input),
    onSuccess: (match) => {
      // The answer is the whole match, so its page and the home page can both show it already.
      qc.setQueryData<MatchDetail>(['match', orgId, match.id], match);
      qc.setQueryData<MatchWithTeams[]>(['matches', orgId], (old) =>
        old
          ? [match, ...old.filter((m) => m.id !== match.id)].sort((a, b) =>
              b.scheduledAt.localeCompare(a.scheduledAt),
            )
          : old,
      );
      // Not returned: waited for, it would keep the scorer from the match until every list was in.
      void qc.invalidateQueries({ queryKey: ['matches', orgId] });
    },
  });
}

/**
 * Files a match under a competition, moves it to another, or (`null`) takes it out.
 * Both the competition it left and the one it joined change, so their tables, top
 * scorers and fixture lists are invalidated org-wide rather than tracked by id.
 */
export function useSetMatchCompetition(id: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (competitionId: string | null) =>
      apiPatch<Match>(`/api/matches/${id}`, { competitionId }),
    onSuccess: (updated) => {
      // The PATCH returns the bare row, so patch the field in rather than replacing the
      // detail (teams, lineups) — the picker settles before the refetch lands.
      qc.setQueryData<MatchDetail>(['match', orgId, id], (old) =>
        old ? { ...old, competitionId: updated.competitionId } : old,
      );
      qc.invalidateQueries({ queryKey: ['match', orgId, id] });
      qc.invalidateQueries({ queryKey: ['matches', orgId] });
      qc.invalidateQueries({ queryKey: ['standings', orgId] });
      qc.invalidateQueries({ queryKey: ['top-scorers', orgId] });
    },
  });
}

/**
 * A match's details: when it kicks off, where, and how long its halves last. Fixture lists show
 * the kick-off and venue, so every match list is refreshed, as well as the match itself.
 */
export function useUpdateMatch(id: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: UpdateMatchInput) => apiPatch<Match>(`/api/matches/${id}`, input),
    onSuccess: (updated) => {
      // The PATCH returns the bare row: merge it into the detail, which also has teams and lineups.
      qc.setQueryData<MatchDetail>(['match', orgId, id], (old) =>
        old ? { ...old, ...updated } : old,
      );
      qc.invalidateQueries({ queryKey: ['match', orgId, id] });
      qc.invalidateQueries({ queryKey: ['matches', orgId] });
    },
  });
}

/**
 * Deletes a match for good, with everything recorded in it. Every page that counted it is
 * refreshed: lists, tables, scorers, and the season figures of its teams and players.
 */
export function useDeleteMatch(id: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    // Fails at once with no signal. Left paused, it would go through by itself on reconnecting,
    // long after the owner had thought better of it.
    networkMode: 'always',
    mutationFn: async () => {
      try {
        await apiDelete<void>(`/api/matches/${id}`);
      } catch (error) {
        // Already gone: another owner got there first, or this one's first answer was lost.
        if (!isMatchGone(error)) throw error;
      }
    },
    onSuccess: () => {
      // Off the lists at once, so the home page never offers a card for it.
      qc.setQueriesData<MatchWithTeams[]>({ queryKey: ['matches', orgId] }, (old) =>
        old?.filter((m) => m.id !== id),
      );
      for (const key of [
        'matches',
        'standings',
        'top-scorers',
        'team-stats',
        'player-career',
        'player-matches',
      ]) {
        qc.invalidateQueries({ queryKey: [key, orgId] });
      }
    },
  });
}

// ── Sport config ─────────────────────────────────────────────────────────────
export const useSportConfig = (sport: string) =>
  useQuery({
    queryKey: ['sport-config', sport],
    queryFn: () => apiGet<SportConfig>(`/api/sports/${sport}/config`),
    enabled: !!sport,
    staleTime: Infinity,
  });

// ── Stats & events ───────────────────────────────────────────────────────────
export const useMatchStats = (id: string, opts?: { refetchMs?: number; enabled?: boolean }) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['match-stats', orgId, id],
    queryFn: () => apiGet<MatchStats>(`/api/matches/${id}/stats`),
    enabled: !!id && !!orgId && (opts?.enabled ?? true),
    refetchInterval: opts?.refetchMs ?? false,
  });
};

export const useMatchEvents = (id: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['match-events', orgId, id],
    // Voided ones too: the live screen has to see the server's "removed" to trust it over the
    // copy it recorded locally.
    queryFn: () => apiGet<MatchEvent[]>(`/api/matches/${id}/events?includeVoided=true`),
    enabled: !!id && !!orgId,
  });
};

// ── Competitions ─────────────────────────────────────────────────────────────
export const useCompetitions = () => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['competitions', orgId],
    queryFn: () => apiGet<Competition[]>('/api/competitions'),
    enabled: !!orgId,
  });
};

export const useCompetition = (id: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['competition', orgId, id],
    queryFn: () => apiGet<Competition>(`/api/competitions/${id}`),
    enabled: !!id && !!orgId,
  });
};

/** The league table, recomputed server-side from COMPLETED matches. */
export const useStandings = (id: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['standings', orgId, id],
    queryFn: () => apiGet<StandingsEntry[]>(`/api/competitions/${id}/standings`),
    enabled: !!id && !!orgId,
  });
};

export const useTopScorers = (id: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['top-scorers', orgId, id],
    queryFn: () => apiGet<TopScorer[]>(`/api/competitions/${id}/top-scorers`),
    enabled: !!id && !!orgId,
  });
};

/** Matches belonging to one competition — fixtures and results for its page. */
export const useCompetitionMatches = (id: string) => {
  const orgId = useActiveOrgId();
  return useQuery({
    queryKey: ['matches', orgId, 'competition', id],
    queryFn: () => apiGet<MatchWithTeams[]>(`/api/matches?competitionId=${id}`),
    enabled: !!id && !!orgId,
    refetchInterval: whileInPlay,
  });
};

export function useCreateCompetition() {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: CreateCompetitionInput) => apiPost<Competition>('/api/competitions', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['competitions', orgId] }),
  });
}

export function useUpdateCompetition(id: string) {
  const qc = useQueryClient();
  const orgId = useActiveOrgId();
  return useMutation({
    mutationFn: (input: UpdateCompetitionInput) =>
      apiPatch<Competition>(`/api/competitions/${id}`, input),
    onSuccess: (competition) => {
      qc.setQueryData(['competition', orgId, id], competition);
      qc.invalidateQueries({ queryKey: ['competitions', orgId] });
      qc.invalidateQueries({ queryKey: ['competition', orgId, id] });
    },
  });
}
