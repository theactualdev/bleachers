'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { canChangePeriodLength } from '@bleachers/sport-engine';
import type { Competition, Match, Player, RosterEntryWithPlayer, Team } from '@bleachers/types';
import { ApiError } from '@/lib/api';
import {
  useRemoveFromRoster,
  useSetJerseyNumber,
  useUpdateCompetition,
  useUpdateMatch,
  useUpdatePlayer,
  useUpdateTeam,
} from '@/lib/hooks';
import { HalfLengthPicker } from '@/components/half-length-picker';
import { KickoffFields, VenueField } from '@/components/kickoff-fields';
import { ColourSwatches } from '@/components/team-registration-form';
import { kickoffFromInputs, kickoffInputs } from '@/lib/kickoff';
import { Button } from '@/components/ui/button';
import { ImagePicker } from '@/components/ui/image-picker';
import { Input, Label } from '@/components/ui/input';
import { Spinner } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/sheet';

/*
 * Edit sheets for records a club has already set up. Each form mounts when its sheet opens, so it
 * starts from the record as it is now, and closes the sheet once the server has saved the change.
 * A failed save keeps the sheet open with the reason, and nothing typed is lost.
 */

function SaveError({ error }: { error: unknown }) {
  return (
    <p role="alert" className="text-negative text-sm">
      {error instanceof ApiError ? error.message : 'Could not save that — try again'}
    </p>
  );
}

function NameField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} value={value} maxLength={120} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function SaveButton({ disabled, pending }: { disabled: boolean; pending: boolean }) {
  return (
    <Button type="submit" className="w-full" disabled={disabled || pending}>
      {pending && <Spinner />} Save
    </Button>
  );
}

// ── Team ─────────────────────────────────────────────────────────────────────

export function EditTeamSheet({
  team,
  open,
  onClose,
}: {
  team: Team;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Edit team">
      <EditTeamForm team={team} onDone={onClose} />
    </Sheet>
  );
}

function EditTeamForm({ team, onDone }: { team: Team; onDone: () => void }) {
  const update = useUpdateTeam(team.id);
  const [name, setName] = useState(team.name);
  const [colour, setColour] = useState(team.colors.primary);
  const [logo, setLogo] = useState<string | null>(team.logo);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    update.mutate(
      { name: name.trim(), colors: { ...team.colors, primary: colour }, logo },
      { onSuccess: onDone },
    );
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="flex justify-center">
        <ImagePicker value={logo} onChange={setLogo} label="Team logo" shape="square" />
      </div>
      <NameField label="Team name" value={name} onChange={setName} />
      <ColourSwatches value={colour} onChange={setColour} />
      {update.isError && <SaveError error={update.error} />}
      <SaveButton disabled={!name.trim()} pending={update.isPending} />
    </form>
  );
}

// ── A player's place on a team ───────────────────────────────────────────────

/** Shirt number, or taking the player off the team. Opened from a roster row. */
export function RosterEntrySheet({
  teamId,
  teamName,
  entry,
  onClose,
}: {
  teamId: string;
  teamName: string;
  /** The row being edited; the sheet is open while this is set. */
  entry: RosterEntryWithPlayer | null;
  onClose: () => void;
}) {
  return (
    <Sheet open={!!entry} onClose={onClose} title={entry?.player.name ?? ''} description={teamName}>
      {entry && (
        <RosterEntryForm key={entry.playerId} teamId={teamId} entry={entry} onDone={onClose} />
      )}
    </Sheet>
  );
}

function RosterEntryForm({
  teamId,
  entry,
  onDone,
}: {
  teamId: string;
  entry: RosterEntryWithPlayer;
  onDone: () => void;
}) {
  const setNumber = useSetJerseyNumber(teamId);
  const [jersey, setJersey] = useState(entry.jerseyNumber ?? '');
  const [confirming, setConfirming] = useState(false);
  const id = useId();

  if (confirming) {
    return (
      <ConfirmRemoval
        teamId={teamId}
        entry={entry}
        onKeep={() => setConfirming(false)}
        onDone={onDone}
      />
    );
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    setNumber.mutate(
      { playerId: entry.playerId, jerseyNumber: jersey || null },
      { onSuccess: onDone },
    );
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor={id}>Shirt number</Label>
        <Input
          id={id}
          value={jersey}
          placeholder="None"
          inputMode="numeric"
          onChange={(e) => setJersey(e.target.value.replace(/\D/g, '').slice(0, 3))}
        />
      </div>
      {setNumber.isError && <SaveError error={setNumber.error} />}
      <SaveButton disabled={false} pending={setNumber.isPending} />
      <Button
        type="button"
        variant="ghost"
        className="text-negative w-full"
        onClick={() => setConfirming(true)}
      >
        Take off this team
      </Button>
    </form>
  );
}

function ConfirmRemoval({
  teamId,
  entry,
  onKeep,
  onDone,
}: {
  teamId: string;
  entry: RosterEntryWithPlayer;
  onKeep: () => void;
  onDone: () => void;
}) {
  const remove = useRemoveFromRoster(teamId);
  // Land on "Keep": a stray Enter must not remove anyone.
  const keepRef = useRef<HTMLButtonElement>(null);
  useEffect(() => keepRef.current?.focus(), []);

  return (
    <div className="space-y-4">
      <p className="text-ink-2 text-center text-sm">
        Take {entry.player.name} off this team? They stay in the club, with their past matches and
        stats.
      </p>
      {remove.isError && <SaveError error={remove.error} />}
      <div className="grid grid-cols-2 gap-2.5">
        <Button ref={keepRef} variant="glass" onClick={onKeep}>
          Keep
        </Button>
        <Button
          variant="danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate(entry.playerId, { onSuccess: onDone })}
        >
          {remove.isPending && <Spinner />} Remove
        </Button>
      </div>
    </div>
  );
}

// ── Player ───────────────────────────────────────────────────────────────────

export function EditPlayerSheet({
  player,
  open,
  onClose,
}: {
  player: Player;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Edit player">
      <EditPlayerForm player={player} onDone={onClose} />
    </Sheet>
  );
}

function EditPlayerForm({ player, onDone }: { player: Player; onDone: () => void }) {
  const update = useUpdatePlayer(player.id);
  const [name, setName] = useState(player.name);
  const [photo, setPhoto] = useState<string | null>(player.photo);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    update.mutate({ name: name.trim(), photo }, { onSuccess: onDone });
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="flex justify-center">
        <ImagePicker value={photo} onChange={setPhoto} label="Photo" shape="circle" />
      </div>
      <NameField label="Name" value={name} onChange={setName} />
      {update.isError && <SaveError error={update.error} />}
      <SaveButton disabled={!name.trim()} pending={update.isPending} />
    </form>
  );
}

// ── Competition ──────────────────────────────────────────────────────────────

export function EditCompetitionSheet({
  competition,
  open,
  onClose,
}: {
  competition: Competition;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Edit competition">
      <EditCompetitionForm competition={competition} onDone={onClose} />
    </Sheet>
  );
}

function EditCompetitionForm({
  competition,
  onDone,
}: {
  competition: Competition;
  onDone: () => void;
}) {
  const update = useUpdateCompetition(competition.id);
  const [name, setName] = useState(competition.name);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    update.mutate({ name: name.trim() }, { onSuccess: onDone });
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <NameField label="Competition name" value={name} onChange={setName} />
      {update.isError && <SaveError error={update.error} />}
      <SaveButton disabled={!name.trim()} pending={update.isPending} />
    </form>
  );
}

// ── Match ────────────────────────────────────────────────────────────────────

export function EditMatchSheet({
  match,
  open,
  onClose,
  onDelete,
}: {
  match: Match;
  open: boolean;
  onClose: () => void;
  /** Asks about deleting the match. Left out for anyone who can't. */
  onDelete?: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Match details">
      <EditMatchForm match={match} onDone={onClose} />
      {onDelete && (
        <Button
          variant="ghost"
          className="text-negative hover:text-negative mt-3 w-full"
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" /> Delete match
        </Button>
      )}
    </Sheet>
  );
}

/**
 * When and where a match is played, and how long its halves last. The half length is offered
 * until the first half is over; after that the clock has counted on it, so it's only shown.
 */
function EditMatchForm({ match, onDone }: { match: Match; onDone: () => void }) {
  const update = useUpdateMatch(match.id);
  const initial = kickoffInputs(match.scheduledAt);
  const [date, setDate] = useState(initial.date);
  const [time, setTime] = useState(initial.time);
  const [venue, setVenue] = useState(match.venue ?? '');
  const [halfMinutes, setHalfMinutes] = useState(Math.round(match.periodLengthMs / 60_000));
  const kickoff = kickoffFromInputs(date, time);
  const halfLengthOpen = canChangePeriodLength(match);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!kickoff) return;
    // Left alone, the kick-off keeps its exact moment rather than being rounded to the minute.
    const moved = date !== initial.date || time !== initial.time;
    update.mutate(
      {
        ...(moved ? { scheduledAt: kickoff } : {}),
        venue: venue.trim() || null,
        ...(halfLengthOpen ? { periodLengthMs: halfMinutes * 60_000 } : {}),
      },
      { onSuccess: onDone },
    );
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <KickoffFields date={date} time={time} onDate={setDate} onTime={setTime} />
      <VenueField value={venue} onChange={setVenue} />
      {halfLengthOpen ? (
        <HalfLengthPicker value={halfMinutes} onChange={setHalfMinutes} />
      ) : (
        <div>
          <p className="text-eyebrow text-ink-3 mb-1">Half length</p>
          <p className="text-ink-2 text-sm">
            {halfMinutes} minutes a half. It can&apos;t change once the first half is over.
          </p>
        </div>
      )}
      {update.isError && <SaveError error={update.error} />}
      <SaveButton disabled={!kickoff} pending={update.isPending} />
    </form>
  );
}
