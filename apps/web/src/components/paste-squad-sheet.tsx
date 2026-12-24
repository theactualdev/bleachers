'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { MAX_SQUAD } from '@bleachers/types';
import { ApiError } from '@/lib/api';
import { parseSquadList, splitNew, type SquadPlayer } from '@/lib/squad-list';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/input';
import { Spinner } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/sheet';

const EXAMPLE = '7 Ade Bello\nChidi Okafor\nTunde Bakare 10';

/** "A, B, C and 4 more": enough to recognise what was left out without burying the squad. */
function some(names: string[]): string {
  const shown = names.slice(0, 3).join(', ');
  return names.length > 3 ? `${shown} and ${names.length - 3} more` : shown;
}

/**
 * "Paste a list" and the sheet it opens: a squad in one go from a WhatsApp message, a spreadsheet
 * or a note, showing who it found before anything is added.
 *
 * What was pasted stays put until it has been added, so a stray tap outside the sheet, or a save
 * that fails, doesn't lose it.
 */
export function PasteSquad({
  taken,
  room = MAX_SQUAD,
  onAdd,
}: {
  /** Who's on the team already. */
  taken: { name: string; jerseyNumber?: string | null }[];
  /** How many more fit. */
  room?: number;
  /** Adds them; the sheet closes once it's done, or says so if it throws. */
  onAdd: (players: SquadPlayer[]) => void | Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [listNumbers, setListNumbers] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  const list = useMemo(() => parseSquadList(text, { listNumbers }), [text, listNumbers]);
  const { fresh, already, over } = splitNew(list.players, taken, room);

  async function add() {
    setAdding(true);
    setError(null);
    try {
      await onAdd(fresh);
      setOpen(false);
      setText('');
      setListNumbers(false);
    } catch (e) {
      setError(e);
    } finally {
      setAdding(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="glass"
        className="w-full"
        disabled={room <= 0}
        onClick={() => setOpen(true)}
      >
        <ClipboardPaste className="h-4 w-4" /> Paste a list
      </Button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Paste a squad list"
        description="From a message, a spreadsheet or a note: one player a line."
        initialFocus={fieldRef}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={id}>Squad list</Label>
            <textarea
              ref={fieldRef}
              id={id}
              rows={5}
              maxLength={10_000}
              placeholder={EXAMPLE}
              value={text}
              autoCapitalize="words"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => {
                setText(e.target.value);
                setError(null);
              }}
              className="glass text-ink-1 placeholder:text-ink-3 focus-visible:ring-brand block w-full resize-none rounded-md px-4 py-3 text-base leading-relaxed focus-visible:outline-none focus-visible:ring-2"
            />
            <p className="text-ink-3 text-xs">
              Shirt numbers are optional. Phone numbers, emails and birthdays are left out.
            </p>
          </div>

          {list.numbered && (
            <label className="text-ink-2 flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={listNumbers}
                onChange={(e) => setListNumbers(e.target.checked)}
                className="accent-brand h-5 w-5 shrink-0"
              />
              1, 2, 3… are shirt numbers
            </label>
          )}

          {fresh.length > 0 && (
            <ul
              aria-label="Players to add"
              className="border-hairline divide-hairline max-h-60 divide-y overflow-y-auto rounded-md border"
            >
              {fresh.map((p, i) => (
                <li key={i} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="text-ink-3 tabnums w-7 shrink-0 text-right font-semibold">
                    {p.jerseyNumber ?? '–'}
                  </span>
                  <span className="text-ink-1 min-w-0 truncate font-medium">{p.name}</span>
                </li>
              ))}
            </ul>
          )}

          <div role="status" className="text-ink-2 space-y-1 text-sm empty:hidden">
            {already.length > 0 && <p>Already there: {some(already)}</p>}
            {list.skipped.length > 0 && <p>Left out: {some(list.skipped)}</p>}
            {over > 0 && (
              <p>
                Only {room} more fit, so the last {over} {over === 1 ? 'is' : 'are'} left out.
              </p>
            )}
          </div>

          {/* If everyone turns out to be there, only the answer was lost, not the save. */}
          {error !== null && fresh.length > 0 && (
            <p role="alert" className="text-negative text-sm">
              {error instanceof ApiError
                ? error.message
                : 'Could not add these players — try again'}
            </p>
          )}

          <Button
            type="button"
            className="w-full"
            disabled={fresh.length === 0 || adding}
            onClick={() => void add()}
          >
            {adding ? (
              <Spinner />
            ) : fresh.length === 0 ? (
              'Add players'
            ) : (
              `Add ${fresh.length} ${fresh.length === 1 ? 'player' : 'players'}`
            )}
          </Button>
        </div>
      </Sheet>
    </>
  );
}
