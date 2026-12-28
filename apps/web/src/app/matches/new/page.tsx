'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { CalendarClock, Check, ChevronRight, Play, Plus, X } from 'lucide-react';
import { getSportConfig } from '@bleachers/sport-engine';
import type { LineupSelection, Sport, Team } from '@bleachers/types';
import { AuthGate } from '@/components/auth-gate';
import { HalfLengthPicker } from '@/components/half-length-picker';
import { KickoffFields, VenueField } from '@/components/kickoff-fields';
import { PageHeader } from '@/components/page-header';
import { TeamRegistrationForm } from '@/components/team-registration-form';
import { useCompetitions, useCreateMatch, useMatches, useRoster, useTeams } from '@/lib/hooks';
import { kickoffFromInputs } from '@/lib/kickoff';
import { suggestedHalfLengthMs } from '@/lib/match-clock';
import { byShirtNumber } from '@/lib/roster';
import { useSettled } from '@/lib/use-settled';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton, Spinner } from '@/components/ui/misc';
import { InlineQueryError, QueryErrorState } from '@/components/ui/query-error';
import { Select } from '@/components/ui/select';
import { cn, uuid } from '@/lib/utils';

/** Only football has a scoring engine so far, so every match made here is football. */
const SPORT: Sport = 'FOOTBALL';

const MINUTE_MS = 60_000;

function CreateMatchFlow() {
  const router = useRouter();
  const { data: teams, isLoading, isError, error, refetch } = useTeams();
  const { data: matches } = useMatches();
  const create = useCreateMatch();

  const [step, setStep] = useState(0);
  // "Start match now" can appear right where "Next" was, and only an owner can delete a match.
  const settled = useSettled(step);
  const [homeTeamId, setHome] = useState('');
  const [awayTeamId, setAway] = useState('');
  const [tier, setTier] = useState<'BASIC' | 'ADVANCED'>('BASIC');
  // '' is "no competition" — the default, and what the picker's None option sets.
  const [competitionId, setCompetitionId] = useState('');
  // Null until the scorer picks one: until then, what these teams played to last time.
  const [halfMinutes, setHalfMinutes] = useState<number | null>(null);
  const [venue, setVenue] = useState('');
  // Saving for later needs both: a fixture dated the moment it was made tells parents nothing.
  const [kickoffDate, setKickoffDate] = useState('');
  const [kickoffTime, setKickoffTime] = useState('');
  const kickoff = kickoffFromInputs(kickoffDate, kickoffTime);
  const [homeOut, setHomeOut] = useState<Set<string>>(new Set());
  const [awayOut, setAwayOut] = useState<Set<string>>(new Set());
  // Bumped each time the embedded form creates a team, so it remounts empty for the next one.
  // Without it the same instance carries the first team's name, colour and squad into the second.
  const [teamFormKey, setTeamFormKey] = useState(0);

  const canNextTeams = homeTeamId && awayTeamId && homeTeamId !== awayTeamId;

  const homeSquad = useRoster(homeTeamId);
  const awaySquad = useRoster(awayTeamId);
  const homeRoster = homeSquad.data;
  const awayRoster = awaySquad.data;

  const homeLineup: LineupSelection[] = useMemo(
    () =>
      (homeRoster ?? [])
        .filter((r) => !homeOut.has(r.playerId))
        .map((r) => ({ playerId: r.playerId, isStarter: true })),
    [homeRoster, homeOut],
  );
  const awayLineup: LineupSelection[] = useMemo(
    () =>
      (awayRoster ?? [])
        .filter((r) => !awayOut.has(r.playerId))
        .map((r) => ({ playerId: r.playerId, isStarter: true })),
    [awayRoster, awayOut],
  );

  const halfLength =
    halfMinutes ??
    suggestedHalfLengthMs(
      matches ?? [],
      [homeTeamId, awayTeamId],
      getSportConfig(SPORT).periods.periodLengthMs,
    ) / MINUTE_MS;

  // Locked until the next page opens, not only until the match is made: on a slow phone there's
  // time in between to press again.
  const starting = create.isPending || create.isSuccess;
  // What was last asked for, and the id it went with.
  const request = useRef({ body: '', id: '' });

  function start(startNow: boolean) {
    const input = {
      sport: SPORT,
      homeTeamId,
      awayTeamId,
      venue: venue.trim() || undefined,
      // Started now, it kicks off now; saved for later, at the day and time picked.
      scheduledAt: startNow ? undefined : (kickoff ?? undefined),
      statTier: tier,
      periodLengthMs: halfLength * MINUTE_MS,
      competitionId: competitionId || undefined,
      startNow,
      homeLineup,
      awayLineup,
    };
    // Pressed again unchanged, after the signal dropped, it's the same request: the server gives
    // back the match it already made. Anything changed since makes it a new one.
    const body = JSON.stringify(input);
    if (request.current.body !== body) request.current = { body, id: uuid() };
    create.mutate(
      { id: request.current.id, ...input },
      { onSuccess: (match) => router.replace(startNow ? `/matches/${match.id}/live` : `/`) },
    );
  }

  // By the button that was pressed: on a phone, the other one can be off the screen.
  const problem = create.isError && (
    <p role="alert" className="text-negative text-sm">
      {create.error.message}
    </p>
  );

  return (
    <>
      <PageHeader title="New match" />
      <div className={cn('space-y-4 p-4', !settled && 'pointer-events-none')}>
        <Steps current={step} labels={['Teams', 'Lineups', 'Start']} />

        {step === 0 && (
          <motion.div
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-4"
          >
            {isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : isError && !teams ? (
              <QueryErrorState what="your teams" error={error} onRetry={() => refetch()} />
            ) : !teams || teams.length < 2 ? (
              <div className="space-y-3">
                <p className="text-eyebrow text-ink-3">
                  Create your {(teams?.length ?? 0) === 0 ? 'first' : 'second'} team
                </p>
                <TeamRegistrationForm
                  key={teamFormKey}
                  compact
                  onDone={() => {
                    setTeamFormKey((k) => k + 1);
                    void refetch();
                  }}
                />
              </div>
            ) : (
              <>
                <TeamPicker
                  label="Home"
                  teams={teams}
                  value={homeTeamId}
                  exclude={awayTeamId}
                  onChange={setHome}
                />
                <TeamPicker
                  label="Away"
                  teams={teams}
                  value={awayTeamId}
                  exclude={homeTeamId}
                  onChange={setAway}
                />
                <NewTeamTile onCreated={() => refetch()} />
                <Button className="w-full" disabled={!canNextTeams} onClick={() => setStep(1)}>
                  Next: Lineups <ChevronRight className="h-4 w-4" />
                </Button>
              </>
            )}
          </motion.div>
        )}

        {step === 1 && (
          <motion.div
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-4"
          >
            {((homeRoster?.length ?? 0) > 0 || (awayRoster?.length ?? 0) > 0) && (
              <p className="text-ink-2 text-sm">
                Everyone starts in. Tap anyone who isn’t playing today.
              </p>
            )}
            <LineupPicker
              title={teams?.find((t) => t.id === homeTeamId)?.name ?? 'Home'}
              squad={homeSquad}
              out={homeOut}
              toggle={(pid) => setHomeOut((s) => toggle(s, pid))}
            />
            <LineupPicker
              title={teams?.find((t) => t.id === awayTeamId)?.name ?? 'Away'}
              squad={awaySquad}
              out={awayOut}
              toggle={(pid) => setAwayOut((s) => toggle(s, pid))}
            />
            <p className="text-ink-3 text-xs">
              Tip: you can start with empty lineups and add players later — team-level events still
              work.
            </p>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setStep(0)}>
                Back
              </Button>
              <Button className="flex-1" onClick={() => setStep(2)}>
                Next <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-4"
          >
            <CompetitionPicker value={competitionId} onChange={setCompetitionId} />
            <VenueField value={venue} onChange={setVenue} />
            <HalfLengthPicker value={halfLength} onChange={setHalfMinutes} />
            <div>
              <p className="text-eyebrow text-ink-3 mb-2">Stat detail</p>
              <div className="grid grid-cols-2 gap-2">
                <TierButton
                  active={tier === 'BASIC'}
                  onClick={() => setTier('BASIC')}
                  title="Basic"
                  hint="Goals, cards, subs"
                />
                <TierButton
                  active={tier === 'ADVANCED'}
                  onClick={() => setTier('ADVANCED')}
                  title="Advanced"
                  hint="Shots, duels, more"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 pt-2">
              {create.variables?.startNow && problem}
              <Button size="lg" disabled={starting} onClick={() => start(true)}>
                {starting ? <Spinner /> : <Play className="h-5 w-5" />} Start match now
              </Button>
            </div>
            <section aria-labelledby="save-for-later" className="glass space-y-3 rounded-xl p-4">
              <div>
                <h2 id="save-for-later" className="text-ink-1 text-sm font-semibold">
                  Or save it for later
                </h2>
                <p className="text-ink-3 mt-0.5 text-xs">
                  Pick the day and kick-off time. Parents see it on the club page.
                </p>
              </div>
              <KickoffFields
                date={kickoffDate}
                time={kickoffTime}
                onDate={setKickoffDate}
                onTime={setKickoffTime}
              />
              {!create.variables?.startNow && problem}
              <Button
                size="lg"
                variant="outline"
                className="w-full"
                disabled={starting || !kickoff}
                onClick={() => start(false)}
              >
                <CalendarClock className="h-5 w-5" /> Save for later
              </Button>
            </section>
            <Button
              variant="ghost"
              className="w-full"
              disabled={starting}
              onClick={() => setStep(1)}
            >
              Back
            </Button>
          </motion.div>
        )}
      </div>
    </>
  );
}

function toggle(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

function Steps({ current, labels }: { current: number; labels: string[] }) {
  return (
    <div className="flex items-center gap-2">
      {labels.map((label, i) => (
        <div key={label} className="flex flex-1 flex-col items-center gap-1.5">
          <div
            className={cn(
              'h-1.5 w-full rounded-full transition-colors duration-300',
              i <= current ? 'bg-brand' : 'bg-glass',
            )}
          />
          <span className={cn('text-eyebrow', i === current ? 'text-ink-1' : 'text-ink-3')}>
            {label}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * "+ New team" tile — collapsed, it's just an affordance next to the
 * pickers; tapping it swaps in the same compact `TeamRegistrationForm` used
 * for the &lt;2-team empty state, so the wizard never needs a trip to the
 * Teams tab. Collapses itself again once the team is created.
 */
function NewTeamTile({ onCreated }: { onCreated: (team: Team) => void }) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="glass border-hairline text-ink-3 hover:text-ink-1 ease-spring flex w-full items-center justify-center gap-2 rounded-md border border-dashed p-3 text-sm font-semibold transition-all duration-200 active:scale-[0.98]"
      >
        <Plus className="h-4 w-4" /> New team
      </button>
    );
  }

  return (
    <Card className="p-3">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-eyebrow text-ink-3">New team</p>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Cancel new team"
          className="text-ink-3 hover:text-ink-1 ease-spring transition-colors duration-200 active:scale-90"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <TeamRegistrationForm
        compact
        onDone={(team) => {
          setOpen(false);
          onCreated(team);
        }}
      />
    </Card>
  );
}

function TeamPicker({
  label,
  teams,
  value,
  exclude,
  onChange,
}: {
  label: string;
  teams: { id: string; name: string; colors: unknown }[];
  value: string;
  exclude: string;
  onChange: (id: string) => void;
}) {
  return (
    <div>
      <p className="text-eyebrow text-ink-3 mb-2">{label}</p>
      <div className="grid grid-cols-2 gap-2">
        {teams
          .filter((t) => t.id !== exclude)
          .map((t) => (
            <button
              key={t.id}
              onClick={() => onChange(t.id)}
              className={cn(
                'ease-spring flex items-center gap-2.5 rounded-md border p-3 text-left text-sm transition-all duration-200 active:scale-[0.98]',
                value === t.id
                  ? 'border-brand/50 bg-brand/10 text-ink-1'
                  : 'glass text-ink-2 hover:text-ink-1',
              )}
            >
              <span
                className="h-6 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: (t.colors as { primary: string }).primary }}
              />
              <span className="truncate font-semibold">{t.name}</span>
            </button>
          ))}
      </div>
    </div>
  );
}

/**
 * Optional: file the match under one of the org's competitions so its result lands in
 * that table. Only competitions of the match's sport are offered — the API refuses the
 * rest. Renders nothing when there is nothing to pick, keeping the quick path quick.
 */
function CompetitionPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { data: competitions } = useCompetitions();
  const eligible = (competitions ?? []).filter((c) => c.sport === SPORT);
  if (eligible.length === 0) return null;

  return (
    <div>
      <p className="text-eyebrow text-ink-3 mb-2">Competition</p>
      <Select
        aria-label="Competition"
        value={value}
        onChange={onChange}
        options={[
          { value: '', label: 'None' },
          ...eligible.map((c) => ({ value: c.id, label: c.name })),
        ]}
      />
    </div>
  );
}

function LineupPicker({
  title,
  squad: { data: roster, isError, refetch },
  out,
  toggle,
}: {
  title: string;
  squad: ReturnType<typeof useRoster>;
  out: Set<string>;
  toggle: (playerId: string) => void;
}) {
  const titleId = useId();
  const sorted = useMemo(() => [...(roster ?? [])].sort(byShirtNumber), [roster]);
  const playing = sorted.filter((r) => !out.has(r.playerId)).length;

  return (
    <Card role="group" aria-labelledby={titleId} className="p-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <p id={titleId} className="text-ink-1 min-w-0 truncate text-sm font-semibold">
          {title}
        </p>
        {sorted.length > 0 && (
          <p role="status" className="text-ink-2 tabnums shrink-0 text-xs font-medium">
            {playing === sorted.length ? `All ${playing}` : `${playing} of ${sorted.length}`}{' '}
            playing
          </p>
        )}
      </div>
      {!roster ? (
        isError ? (
          <InlineQueryError what="this squad" onRetry={() => refetch()} />
        ) : (
          <Skeleton className="h-9 w-full" />
        )
      ) : roster.length === 0 ? (
        <p className="text-ink-3 text-xs">No roster — add players on the team page.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {sorted.map((r) => {
            const inLineup = !out.has(r.playerId);
            // The tick goes as well as the colour, and its space stays, so nothing jumps along
            // the row as people are tapped out.
            return (
              <button
                key={r.playerId}
                type="button"
                aria-pressed={inLineup}
                onClick={() => toggle(r.playerId)}
                className={cn(
                  'ease-spring rounded-pill flex min-h-10 items-center gap-1.5 border py-1.5 pl-2.5 pr-3.5 text-left text-sm font-medium transition-all duration-200 active:scale-95',
                  inLineup
                    ? 'border-brand/50 bg-brand/10 text-ink-1'
                    : 'border-hairline text-ink-3 border-dashed',
                )}
              >
                {inLineup ? (
                  <Check className="text-brand h-4 w-4 shrink-0" aria-hidden />
                ) : (
                  <X className="h-4 w-4 shrink-0" aria-hidden />
                )}
                {r.jerseyNumber ? `${r.jerseyNumber} · ` : ''}
                {r.player.name}
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function TierButton({
  active,
  onClick,
  title,
  hint,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  hint: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      // These act as a radio group, so the selected one needs to be announced,
      // not just coloured — the previous styling carried the whole meaning.
      aria-pressed={active}
      className={cn(
        'ease-spring rounded-md border p-4 text-left transition-all duration-200 active:scale-[0.98]',
        active ? 'border-brand ring-brand/45 bg-brand/10 ring-2' : 'glass',
      )}
    >
      <div className={cn('font-semibold', active ? 'text-brand' : 'text-ink-1')}>{title}</div>
      <div className="text-ink-3 text-xs">{hint}</div>
    </button>
  );
}

export default function NewMatchPage() {
  return (
    <AuthGate>
      <CreateMatchFlow />
    </AuthGate>
  );
}
