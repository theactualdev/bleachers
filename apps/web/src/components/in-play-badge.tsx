import { Badge, LiveDot } from '@/components/ui/misc';
import { isHalfTime, type ClockFields } from '@/lib/match-clock';

/** A match being played: live, at half time, or stopped for a moment. All of it reads as live. */
export function InPlayBadge({ match, className }: { match: ClockFields; className?: string }) {
  return (
    <Badge variant="live" className={className}>
      <LiveDot />
      {isHalfTime(match) ? 'HT' : match.status === 'PAUSED' ? 'Paused' : 'Live'}
    </Badge>
  );
}
