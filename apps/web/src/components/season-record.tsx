import type { TeamStats } from '@bleachers/types';
import { FormStrip } from '@/components/form-strip';
import { Card } from '@/components/ui/card';

/** How a team has done: played, won, drawn, lost, its goals, and its last five results. */
export function SeasonRecord({ title, stats }: { title: string; stats: TeamStats }) {
  return (
    <section aria-label={title}>
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-eyebrow text-ink-3">{title}</h2>
          <FormStrip form={stats.form} />
        </div>
        <div className="grid grid-cols-4 gap-2 text-center">
          {(
            [
              ['Played', stats.played],
              ['Won', stats.won],
              ['Drawn', stats.drawn],
              ['Lost', stats.lost],
            ] as const
          ).map(([label, value]) => (
            <div key={label}>
              <p className="font-display tabnums text-ink-1 text-xl font-bold">{value}</p>
              <p className="text-eyebrow text-ink-3">{label}</p>
            </div>
          ))}
        </div>
        <p className="text-ink-3 mt-3 text-center text-xs">
          <span className="tabnums text-ink-2">{stats.goalsFor}</span> scored ·{' '}
          <span className="tabnums text-ink-2">{stats.goalsAgainst}</span> conceded
        </p>
      </Card>
    </section>
  );
}
