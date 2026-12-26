/**
 * When a match kicks off: from the form's day and time inputs to the moment the API stores, back
 * again for the edit form, and in words for the pages parents read ("Sun 27 Dec, 10:30").
 * The inputs are the phone's own local time, which is the club's for everyone at the ground.
 */

const DATE_INPUT = /^\d{4}-\d{2}-\d{2}$/;
const TIME_INPUT = /^\d{2}:\d{2}$/;

/** The day (`2026-12-27`) and time (`10:30`) a scorer picked, as an ISO moment; null until both are. */
export function kickoffFromInputs(date: string, time: string): string | null {
  if (!DATE_INPUT.test(date) || !TIME_INPUT.test(time)) return null;
  const at = new Date(`${date}T${time}`);
  if (Number.isNaN(at.getTime())) return null;
  // `new Date` rolls an impossible day (2026-02-30) into the next month: refuse it instead.
  if (kickoffInputs(at.toISOString()).date !== date) return null;
  return at.toISOString();
}

/** A stored kick-off, back in the form's day and time inputs. */
export function kickoffInputs(iso: string): { date: string; time: string } {
  const at = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
  };
}

/** The calendar day of a moment in a time zone, comparable as a string. */
function dayIn(at: Date, timeZone?: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(at);
}

interface KickoffOptions {
  /** For tests; left out, the phone's clock and time zone. */
  now?: Date;
  timeZone?: string;
}

/** The kick-off's day ("Today", "Tomorrow", "Sun 27 Dec") and time ("10:30"), apart. */
export function kickoffParts(
  iso: string,
  { now = new Date(), timeZone }: KickoffOptions = {},
): { day: string; time: string } {
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);

  const tomorrow = new Date(now.getTime() + 24 * 60 * 60_000);
  if (dayIn(at, timeZone) === dayIn(now, timeZone)) return { day: 'Today', time };
  if (dayIn(at, timeZone) === dayIn(tomorrow, timeZone)) return { day: 'Tomorrow', time };

  return { day: calendarDay(iso, { timeZone }), time };
}

/** "Sun 27 Dec", whenever it's read: never "Today", which is wrong by tomorrow in a message. */
export function calendarDay(iso: string, { timeZone }: Pick<KickoffOptions, 'timeZone'> = {}) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')}`;
}

/**
 * The day a match was played, for a result: "Today", "Yesterday", "Sat 12 Dec", and the year too
 * once it isn't this one.
 */
export function matchDay(iso: string, { now = new Date(), timeZone }: KickoffOptions = {}): string {
  const played = dayIn(new Date(iso), timeZone);
  if (played === dayIn(new Date(now.getTime() - 24 * 60 * 60_000), timeZone)) return 'Yesterday';
  const { day } = kickoffParts(iso, { now, timeZone });
  if (day === 'Today' || day === 'Tomorrow') return day;
  const year = (at: Date) =>
    new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric' }).format(at);
  return year(new Date(iso)) === year(now) ? day : `${day} ${year(new Date(iso))}`;
}

/** "Today, 18:00", "Tomorrow, 10:00", or "Sun 27 Dec, 10:30". */
export function formatKickoff(iso: string, options: KickoffOptions = {}): string {
  const { day, time } = kickoffParts(iso, options);
  return `${day}, ${time}`;
}
