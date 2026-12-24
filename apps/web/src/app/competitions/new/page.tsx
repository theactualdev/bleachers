'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import type { CompetitionFormat } from '@bleachers/types';
import { AuthGate } from '@/components/auth-gate';
import { PageHeader } from '@/components/page-header';
import { useCreateCompetition } from '@/lib/hooks';
import { ApiError } from '@/lib/api';
import { formatLabel } from '@/lib/competition-format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

/**
 * The formats that do what they say. The API also takes KNOCKOUT, GROUPS and LADDER, but they'd
 * only group matches as a collection does, with no bracket or table: offer each once it has one.
 */
const FORMATS: { value: CompetitionFormat; hint: string }[] = [
  {
    value: 'ROUND_ROBIN',
    hint: 'Everyone plays everyone. The table moves as results land.',
  },
  {
    value: 'COLLECTION',
    hint: 'Just a group of matches, like friendlies or a cup run. No table.',
  },
];

function errorMessage(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback;
}

function NewCompetitionScreen() {
  const router = useRouter();
  const create = useCreateCompetition();

  const [name, setName] = useState('');
  const [format, setFormat] = useState<CompetitionFormat>('ROUND_ROBIN');

  // Locked until its page opens, not only until it's made.
  const creating = create.isPending || create.isSuccess;
  const canSubmit = name.trim().length > 0 && !creating;

  async function submit() {
    // Only football has a scoring engine so far, so there's no sport to pick.
    const created = await create.mutateAsync({ name: name.trim(), sport: 'FOOTBALL', format });
    router.push(`/competitions/${created.id}`);
  }

  return (
    <>
      <PageHeader title="New competition" />
      <motion.div
        initial={{ opacity: 0, x: 12 }}
        animate={{ opacity: 1, x: 0 }}
        className="space-y-5 p-4"
      >
        <Input
          aria-label="Competition name"
          placeholder="Competition name…"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <div>
          <p className="text-eyebrow text-ink-3 mb-2">Format</p>
          <div className="grid grid-cols-2 gap-2">
            {FORMATS.map((f) => (
              <ChoiceButton
                key={f.value}
                active={format === f.value}
                onClick={() => setFormat(f.value)}
                title={formatLabel(f.value)}
                hint={f.hint}
              />
            ))}
          </div>
        </div>

        {create.isError && (
          <p className="text-negative text-sm">
            {errorMessage(create.error, 'Could not create this competition — try again')}
          </p>
        )}

        <Button className="w-full" disabled={!canSubmit} onClick={() => void submit()}>
          {creating ? <Spinner /> : 'Create competition'}
        </Button>
      </motion.div>
    </>
  );
}

/**
 * Radio-group tile, copied from the stat-tier picker on the new-match wizard:
 * `aria-pressed` carries the selection for anyone who cannot see the border.
 */
function ChoiceButton({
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

export default function NewCompetitionPage() {
  return (
    <AuthGate>
      <NewCompetitionScreen />
    </AuthGate>
  );
}
