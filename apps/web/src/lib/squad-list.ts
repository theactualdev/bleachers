/** A player as read from a pasted list. */
export interface SquadPlayer {
  name: string;
  jerseyNumber?: string;
}

export interface SquadList {
  players: SquadPlayer[];
  /** What was left out that might have been a player: other lines with words on, and names. */
  skipped: string[];
  /** The list counts itself 1, 2, 3…, which may or may not be shirt numbers. */
  numbered: boolean;
}

const MONTH =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const YEAR = '(?:\\d{4}|\\d{2})';

/**
 * What a club's list often carries that must never end up in a name, since names are on public
 * pages: emails, birthdays and phone numbers. Phone numbers come after dates, so their rule doesn't
 * take a shirt number sitting beside one.
 *
 * May, April, Jan and June are names too, so a day and month alone only count as a birthday with
 * a "th" on them, or after a name.
 */
const PRIVATE: [RegExp, string][] = [
  [/\S+@\S+/g, ' '],
  [/\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/g, ' '],
  [new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?[ -]${MONTH}\\b[ ,.-]*${YEAR}\\b`, 'gi'), ' '],
  [new RegExp(`\\b${MONTH}[ -]\\d{1,2}(?:st|nd|rd|th)?\\b[ ,.-]*\\d{4}\\b`, 'gi'), ' '],
  [new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)[ -]${MONTH}\\b`, 'gi'), ' '],
  [new RegExp(`(\\p{L}\\s+)\\d{1,2} ${MONTH}\\s*$`, 'giu'), '$1'],
  [/\+?\d[\d ()./-]{5,}\d/g, ' '],
  [/\d{4,}/g, ' '],
  // What those were labelled, and an age, which would read as a shirt number.
  [/\s(?:dob|d\.o\.b|born|aged?|tel|mob|mobile|phone|email)\b.*$/gi, ' '],
  // A parent, named beside their child.
  [/(?:^|[\s,(/-])(?:mum|mom|dad|mother|father|parents?|guardian|carer)\b.*$/gi, ' '],
];

const ABBREVIATED = 'GK|CB|LB|RB|LWB|RWB|CM|DM|AM|CDM|CAM|LM|RM|LW|RW|CF|ST|DEF|MID|FWD|SUB';
const POSITION = new RegExp(
  `^(?:${ABBREVIATED}|goalkeepers?|goalies?|keepers?|defenders?|midfielders?|midfield|forwards?|strikers?|wingers?|attackers?|captain|vice[- ]captain|c|vc)$`,
  'i',
);
/** Beside a name only the abbreviations, in capitals: "Kofi Mensah GK", "CB Joe Day". */
const LEADING_POSITION = new RegExp(`^(?:${ABBREVIATED})\\s+(?=\\S)`);
const TRAILING_POSITION = new RegExp(`\\s+(?:${ABBREVIATED})$`);

/** Lines that head a list or a column rather than name a player. */
const HEADING =
  /^(?:(?:first|last|full|player|players|shirt|squad|jersey|kit|parent|contact)\s*)?(?:names?|players?|surname|numbers?|no|shirt|positions?|pos|dob|date of birth|birthday|age|phone|mobile|email|subs?|substitutes?|bench|starting(?: xi)?|starters)$/i;
/** "Harbour FC U12 squad", "Under-12s". */
const TEAM_TITLE =
  /(?:^|\s)(?:fc|afc|squad|team|line-?up|u-?\d{1,2}s?|under[ -]?\d{1,2}s?)(?:\s|$)/i;

/** Longer than any name is a sentence. */
const MAX_WORDS = 5;
const MAX_LENGTH = 60;

/** Only what a name is made of: letters in any alphabet, spaces, hyphens, apostrophes, stops. */
const tidyName = (text: string) =>
  text
    .replace(/[^\p{L}\p{M}\p{N}\s'’.-]/gu, ' ')
    .split(/\s+/)
    .filter((word) => !/^\d+$/.test(word))
    .join(' ')
    .replace(/^[^\p{L}]+|[^\p{L}\p{M}]+$/gu, '')
    .replace(LEADING_POSITION, '')
    .replace(TRAILING_POSITION, '');

interface Line {
  /** The number it was listed under ("3." or "3)"), a shirt number or just a count. */
  listed: string | null;
  number: string | null;
  name: string | null;
  /** Another full name beside it: a parent, or a player on the same line. */
  others: string[];
}

/** Who sent it, on a message copied out of a WhatsApp group, from an iPhone or an Android. */
const SENDER = [
  /^\s*\[[^\]]*\d[^\]]*\]\s*[^:]+:\s*/,
  /^\s*\d{1,2}[/.]\d{1,2}[/.]\d{2,4},?\s+\d{1,2}:\d{2}(?:\s*[ap]m)?\s+-\s+[^:]+:\s*/i,
];

function readLine(raw: string): Line {
  let text = raw
    // Keycap emoji are digits with a frame around them; the rest is invisible direction marks.
    .replace(/[\uFE0F\u20E3\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '');
  for (const sender of SENDER) text = text.replace(sender, '');
  const heading = /:\s*$/.test(text);
  for (const [pattern, instead] of PRIVATE) text = text.replace(pattern, instead);
  // "Ade Bello / Sarah Bello" is a child and a parent, though "1/ Ade Bello" is a count.
  const slash = text.indexOf('/', Math.max(0, text.search(/\p{L}/u)));
  if (slash > 0 && /\p{L}/u.test(text.slice(0, slash))) text = text.slice(0, slash);
  // "(7)" is a number; anything else in brackets is a note.
  text = text
    .replace(/[([]\s*#?(\d{1,3})\s*[)\]]/g, ' $1 ')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/^[^\p{L}\p{N}#]+/u, '');

  const count = /^(\d{1,3})[.)/]\s*/.exec(text);
  if (count) text = text.slice(count[0].length);

  let number: string | null = null;
  const words: { text: string; column: number }[] = [];
  const columns = text.split(/[\t,;|]/);
  columns.forEach((column, i) => {
    for (const part of column.split(/\s[-–—]\s|:|\s[-–—]$|^[-–—]\s/)) {
      let cell = part.trim();
      const before = /^(?:no\b\.?|#)?\s*(\d{1,3})(?!\d)[\s.)–—-]*(?=\p{L}|$)/iu.exec(cell);
      if (before) {
        number ??= before[1]!;
        cell = cell.slice(before[0].length);
      }
      const after = /[\s#]+(?:no\b\.?\s*)?#?(\d{1,3})$/i.exec(cell);
      if (after) {
        number ??= after[1]!;
        cell = cell.slice(0, after.index);
      }
      const name = tidyName(cell);
      if (name && !POSITION.test(name)) words.push({ text: name, column: i });
    }
  });

  const [first, second] = words;
  let name = first?.text ?? null;
  let used = 1;
  const oneWord = (w: string) => !w.includes(' ');
  if (first && second && first.column !== second.column) {
    // A second word in small letters beside a capital is a note ("Ade, asthma"), not a surname.
    const note = /^\p{Lu}/u.test(first.text) && /^\p{Ll}/u.test(second.text);
    if (oneWord(first.text) && oneWord(second.text) && !note) {
      // "Bello, Ade" is surname first; two columns of a spreadsheet are in reading order.
      const surnameFirst = /^\s*\S+,\s+\S/.test(text);
      name = surnameFirst ? `${second.text} ${first.text}` : `${first.text} ${second.text}`;
      used = 2;
    }
  }
  const notAName =
    !name ||
    heading ||
    name.length > MAX_LENGTH ||
    name.split(' ').length > MAX_WORDS ||
    TEAM_TITLE.test(name) ||
    words.every((w) => HEADING.test(w.text));
  return {
    listed: count?.[1] ?? null,
    number,
    name: notAName ? null : name,
    others: notAName
      ? []
      : words.slice(used).flatMap((w) => (/^\p{Lu}.* \p{Lu}/u.test(w.text) ? w.text : [])),
  };
}

/** The people on a line that names several: "DEF: Tom, 7 Sam, Kai". Null for any other line. */
function peopleOnLine(line: string): string[] | null {
  const listed = /^[^:,\d]{1,30}:\s*(.+,.+)$/.exec(line)?.[1];
  const people = listed?.split(',');
  return people?.every((p) => /^\p{Lu}/u.test(readLine(p).name ?? '')) ? people : null;
}

/**
 * Read a squad out of whatever a coach has it in: a WhatsApp message, a spreadsheet, a note. One
 * player a line (or all on one line, with commas), with a shirt number if there is one.
 *
 * A list numbered 1, 2, 3… is far more often just counting than eleven players in shirt order, so
 * those are left off unless `listNumbers` says they're shirts: a missing number is easier to spot
 * than a wrong one.
 */
export function parseSquadList(
  text: string,
  { listNumbers = false }: { listNumbers?: boolean } = {},
): SquadList {
  let lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 1) {
    const parts = lines[0]!.split(/[,;]|\s(?:and|&)\s/);
    const names = parts.flatMap((p) => readLine(p).name ?? []);
    // Two single words are one player ("Bello, Ade" or "Ade,Bello,7").
    if (names.length > 2 || names.filter((n) => n.includes(' ')).length > 1) lines = parts;
  }

  lines = lines.flatMap((line) => peopleOnLine(line) ?? line);

  const read = lines.map((raw) => ({ raw, ...readLine(raw) }));
  const found = read.filter((l) => l.name !== null);
  const counts = read.filter((l) => l.listed !== null).map((l) => Number(l.listed));
  const numbered =
    found.length > 1 && found.every((l) => l.listed) && counts.every((n, i) => n === i + 1);

  return {
    players: found.map((l) => {
      const jerseyNumber = l.number ?? (numbered && !listNumbers ? null : l.listed);
      return jerseyNumber ? { name: l.name!, jerseyNumber } : { name: l.name! };
    }),
    skipped: read.flatMap((l) => {
      if (l.name !== null) return l.others;
      return /\p{L}/u.test(l.raw) ? l.raw.trim().replace(/\s+/g, ' ') : [];
    }),
    numbered,
  };
}

const sameName = (a: string, b: string) => {
  const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
  return key(a) === key(b);
};

/**
 * Sort a pasted list into who to add and who's `already` there, so pasting an updated list twice
 * doesn't double the squad. `over` is how many more there were than `room`.
 *
 * Two players can share a name if the list gives them different shirts. But someone on the team
 * accounts for one player of their name whatever the number says: it's far more often a new shirt
 * than a second Ade Bello.
 */
export function splitNew(
  players: SquadPlayer[],
  taken: { name: string; jerseyNumber?: string | null }[],
  room: number,
) {
  const once = players.filter((p, i) => {
    const before = players.slice(0, i).filter((q) => sameName(q.name, p.name));
    return !before.some(
      (q) => !q.jerseyNumber || !p.jerseyNumber || q.jerseyNumber === p.jerseyNumber,
    );
  });

  const onTeam = [...taken];
  const there = new Set<SquadPlayer>();
  // The right shirt first, so that with two Jacks it's the right one who's left to add.
  for (const sameShirt of [true, false]) {
    for (const p of once) {
      if (there.has(p)) continue;
      const i = onTeam.findIndex(
        (t) => sameName(t.name, p.name) && (!sameShirt || t.jerseyNumber === p.jerseyNumber),
      );
      if (i === -1) continue;
      onTeam.splice(i, 1);
      there.add(p);
    }
  }

  const fresh = once.filter((p) => !there.has(p));
  return {
    fresh: fresh.slice(0, room),
    already: players.filter((p) => !fresh.includes(p)).map((p) => p.name),
    over: Math.max(0, fresh.length - room),
  };
}
