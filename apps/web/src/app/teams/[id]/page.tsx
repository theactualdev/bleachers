'use client';

import { use, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Pencil, UserPlus } from 'lucide-react';
import type { RosterEntryWithPlayer } from '@bleachers/types';
import { AuthGate } from '@/components/auth-gate';
import { PageHeader } from '@/components/page-header';
import {
  useAddToRoster,
  useCreateTeamPlayer,
  useCreateTeamPlayers,
  usePlayers,
  useRoster,
  useTeamMatches,
  useTeamMemberships,
  useTeams,
  useTeamStats,
} from '@/lib/hooks';
import { ApiError } from '@/lib/api';
import { useCanEdit } from '@/lib/org-store';
import { byShirtNumber } from '@/lib/roster';
import { splitNew, type SquadPlayer } from '@/lib/squad-list';
import { EditTeamSheet, RosterEntrySheet } from '@/components/edit-sheets';
import { FormStrip } from '@/components/form-strip';
import { MatchCard } from '@/components/match-card';
import { PasteSquad } from '@/components/paste-squad-sheet';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ImagePicker } from '@/components/ui/image-picker';
import { Input } from '@/components/ui/input';
import { Select, type SelectOption } from '@/components/ui/select';
import { EmptyState, Skeleton, Spinner } from '@/components/ui/misc';
import { InlineQueryError, QueryErrorState } from '@/components/ui/query-error';

function errorMessage(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback;
}

const onTeam = (roster: RosterEntryWithPlayer[]) =>
  roster.map((r) => ({ name: r.player.name, jerseyNumber: r.jerseyNumber }));

/** Brand-new players straight onto this roster: one at a time, or a whole list pasted in. */
function NewPlayerForm({ teamId }: { teamId: string }) {
  const { data: roster, refetch } = useRoster(teamId);
  const createPlayer = useCreateTeamPlayer(teamId);
  const createPlayers = useCreateTeamPlayers(teamId);
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [jerseyNumber, setJerseyNumber] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);

  const canSubmit = name.trim().length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    await createPlayer.mutateAsync({
      name: name.trim(),
      jerseyNumber: jerseyNumber.trim() || undefined,
      photo: photo ?? undefined,
    });
    setName('');
    setJerseyNumber('');
    setPhoto(null);
    // Ready for the next one.
    nameRef.current?.focus();
  }

  async function addList(players: SquadPlayer[]) {
    // Look first: an earlier try may have got through with only its answer lost, and sending the
    // same list again would add everyone twice.
    const { data } = await refetch({ throwOnError: true });
    const { fresh } = splitNew(players, onTeam(data ?? []), players.length);
    if (fresh.length > 0) await createPlayers.mutateAsync({ players: fresh });
  }

  return (
    <Card className="p-3">
      <p className="text-eyebrow text-ink-3 mb-3">New player</p>
      <form onSubmit={submit} className="space-y-3">
        <div className="flex items-center gap-3">
          <ImagePicker value={photo} onChange={setPhoto} shape="circle" />
          <div className="flex min-w-0 flex-1 gap-2">
            <Input
              ref={nameRef}
              aria-label="Player name"
              placeholder="Player name…"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="flex-1"
            />
            <Input
              aria-label="Shirt number"
              placeholder="#"
              value={jerseyNumber}
              onChange={(e) => setJerseyNumber(e.target.value.replace(/\D/g, '').slice(0, 3))}
              inputMode="numeric"
              className="w-14 text-center"
            />
          </div>
        </div>
        {createPlayer.isError && (
          <p className="text-negative text-sm">
            {errorMessage(createPlayer.error, 'Could not add this player — try again')}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={!canSubmit || createPlayer.isPending}>
          {createPlayer.isPending ? <Spinner /> : <UserPlus className="h-4 w-4" />} Add player
        </Button>
      </form>
      {/* Only once the squad is known, so the list can say who's there already. */}
      {roster && (
        <div className="mt-2">
          <PasteSquad taken={onTeam(roster)} onAdd={addList} />
        </div>
      )}
    </Card>
  );
}

function TeamProfile({ id }: { id: string }) {
  const { data: teams } = useTeams();
  const team = teams?.find((t) => t.id === id);
  const { data: roster, isLoading, isError, error, refetch } = useRoster(id);
  const { data: players } = usePlayers();
  const memberships = useTeamMemberships();
  const add = useAddToRoster(id);
  const { data: seasonStats, isError: seasonFailed, refetch: refetchSeason } = useTeamStats(id);
  const { data: teamMatches, isError: matchesFailed, refetch: refetchMatches } = useTeamMatches(id);
  const canEdit = useCanEdit();
  const [editingTeam, setEditingTeam] = useState(false);
  const [editingEntry, setEditingEntry] = useState<RosterEntryWithPlayer | null>(null);

  // Results are finished matches; fixtures are everything still to come or in
  // progress. Both newest-first, which is how a club page is read.
  const results = (teamMatches ?? []).filter(
    (m) => m.status === 'COMPLETED' || m.status === 'ABANDONED',
  );
  const fixtures = (teamMatches ?? []).filter(
    (m) => m.status === 'SCHEDULED' || m.status === 'LIVE' || m.status === 'PAUSED',
  );

  const rosterIds = new Set(roster?.map((r) => r.playerId) ?? []);

  // Sorted into a copy on purpose: `sort` mutates in place, and `roster` is the array React
  // Query is caching.
  const sortedRoster = useMemo(() => [...(roster ?? [])].sort(byShirtNumber), [roster]);

  // Available players + a subtext of the other teams each one already plays for.
  const options: SelectOption[] = (players ?? [])
    .filter((p) => !rosterIds.has(p.id))
    .map((p) => {
      const others = (memberships.get(p.id) ?? []).filter((t) => t.id !== id);
      return {
        value: p.id,
        label: p.name,
        sublabel: others.length ? `On ${others.map((t) => t.name).join(' · ')}` : 'No team yet',
      };
    });

  async function onAdd(playerId: string) {
    // Optimistic — the roster updates instantly; failures roll back in the hook.
    await add.mutateAsync({ playerId });
  }

  return (
    <>
      <PageHeader title="Team" />
      <div className="space-y-4 px-4 py-2">
        <div className="flex items-center gap-4">
          <span
            className="h-12 w-2 shrink-0 rounded-full"
            style={{ backgroundColor: (team?.colors as { primary: string })?.primary ?? '#888' }}
          />
          <h1 className="font-display text-ink-1 min-w-0 flex-1 truncate text-2xl font-bold tracking-tight">
            {team?.name ?? 'Team'}
          </h1>
          {canEdit && team && (
            <Button
              variant="glass"
              size="icon"
              aria-label="Edit team"
              onClick={() => setEditingTeam(true)}
            >
              <Pencil className="h-4 w-4" />
            </Button>
          )}
        </div>

        {seasonFailed && !seasonStats && (
          <InlineQueryError what="this season" onRetry={() => refetchSeason()} />
        )}
        {matchesFailed && !teamMatches && (
          <InlineQueryError what="results and fixtures" onRetry={() => refetchMatches()} />
        )}

        {seasonStats && seasonStats.played > 0 && (
          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-eyebrow text-ink-3">This season</p>
              <FormStrip form={seasonStats.form} />
            </div>
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                ['Played', seasonStats.played],
                ['Won', seasonStats.won],
                ['Drawn', seasonStats.drawn],
                ['Lost', seasonStats.lost],
              ].map(([label, value]) => (
                <div key={label as string}>
                  <p className="font-display tabnums text-ink-1 text-xl font-bold">{value}</p>
                  <p className="text-eyebrow text-ink-3">{label}</p>
                </div>
              ))}
            </div>
            <p className="text-ink-3 mt-3 text-center text-xs">
              <span className="tabnums text-ink-2">{seasonStats.goalsFor}</span> scored ·{' '}
              <span className="tabnums text-ink-2">{seasonStats.goalsAgainst}</span> conceded
            </p>
          </Card>
        )}

        {/* Viewers read the squad; only scorers and owners change it. */}
        {canEdit && (
          <>
            <Select
              value=""
              options={options}
              placeholder="Add player to roster…"
              emptyLabel={
                players && players.length ? 'Everyone is already on this team' : 'No players yet'
              }
              aria-label="Add player to roster"
              onChange={onAdd}
            />

            <NewPlayerForm teamId={id} />
          </>
        )}

        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-[60px] w-full" />
            <Skeleton className="h-[60px] w-full" />
            <Skeleton className="h-[60px] w-full" />
          </div>
        ) : isError && !roster ? (
          <QueryErrorState what="the roster" error={error} onRetry={() => refetch()} />
        ) : roster && roster.length === 0 ? (
          <EmptyState title="Empty roster" hint="Add players above to build this team." />
        ) : (
          <div className="flex flex-col gap-2.5">
            {/* The row opens the player; the pencil beside it (a sibling, since a button
                can't sit inside a link) edits their place on this team. */}
            {sortedRoster.map((r) => {
              const pending = r.id.startsWith('optimistic-');
              return (
                <Card
                  key={r.id}
                  className={`flex items-center gap-1 pr-2 transition-opacity ${pending ? 'opacity-60' : ''}`}
                >
                  <Link
                    href={`/players/${r.playerId}`}
                    className="flex min-w-0 flex-1 items-center gap-3 p-3"
                  >
                    <Avatar src={r.player.photo} name={r.player.name} size="sm" />
                    <span className="text-ink-1 truncate font-semibold">{r.player.name}</span>
                    {r.jerseyNumber && (
                      <span className="text-ink-3 ml-auto shrink-0 text-sm font-semibold">
                        #{r.jerseyNumber}
                      </span>
                    )}
                  </Link>
                  {canEdit && !pending && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="shrink-0"
                      aria-label={`Edit ${r.player.name}`}
                      onClick={() => setEditingEntry(r)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                </Card>
              );
            })}
          </div>
        )}

        {fixtures.length > 0 && (
          <div>
            <h2 className="text-eyebrow text-ink-3 mb-2">Fixtures</h2>
            <div className="flex flex-col gap-2.5">
              {fixtures.map((m) => (
                <MatchCard key={m.id} match={m} />
              ))}
            </div>
          </div>
        )}

        {results.length > 0 && (
          <div>
            <h2 className="text-eyebrow text-ink-3 mb-2">Results</h2>
            <div className="flex flex-col gap-2.5">
              {results.map((m) => (
                <MatchCard key={m.id} match={m} />
              ))}
            </div>
          </div>
        )}
      </div>

      {team && (
        <EditTeamSheet team={team} open={editingTeam} onClose={() => setEditingTeam(false)} />
      )}
      <RosterEntrySheet
        teamId={id}
        teamName={team?.name ?? ''}
        entry={editingEntry}
        onClose={() => setEditingEntry(null)}
      />
    </>
  );
}

export default function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <TeamProfile id={id} />
    </AuthGate>
  );
}
