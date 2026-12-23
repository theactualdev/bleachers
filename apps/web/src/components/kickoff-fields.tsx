'use client';

import { useId } from 'react';
import { Input, Label } from '@/components/ui/input';

/**
 * The day and time a match kicks off, in the phone's own time: the club's, for everyone at the
 * ground.
 */
export function KickoffFields({
  date,
  time,
  onDate,
  onTime,
}: {
  date: string;
  time: string;
  onDate: (date: string) => void;
  onTime: (time: string) => void;
}) {
  const id = useId();
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-date`}>Date</Label>
        <Input
          id={`${id}-date`}
          type="date"
          value={date}
          onChange={(e) => onDate(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-time`}>Kick-off time</Label>
        <Input
          id={`${id}-time`}
          type="time"
          value={time}
          onChange={(e) => onTime(e.target.value)}
        />
      </div>
    </div>
  );
}

/** Where a match is played. Optional: left blank, it's left off. */
export function VenueField({
  value,
  onChange,
}: {
  value: string;
  onChange: (venue: string) => void;
}) {
  const inputId = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={inputId}>Venue</Label>
      <Input
        id={inputId}
        value={value}
        maxLength={200}
        placeholder="Optional, e.g. Hackney Marshes, pitch 3"
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
