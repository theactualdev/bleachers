'use client';

import * as React from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { PopupMenu } from '@/components/ui/popup-menu';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string;
  label: string;
  /** Optional second line rendered under the label (e.g. current teams). */
  sublabel?: string;
}

/**
 * A theme-aware dropdown that replaces the native <select> so options can carry
 * subtext and match the design system. `PopupMenu` handles opening and closing.
 * Pass `value=""` to use it as an action menu (the trigger keeps the placeholder).
 */
export function Select({
  value,
  options,
  placeholder = 'Select…',
  emptyLabel = 'Nothing to add',
  disabled,
  onChange,
  className,
  'aria-label': ariaLabel,
}: {
  value: string;
  options: SelectOption[];
  placeholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  className?: string;
  'aria-label'?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const selected = options.find((o) => o.value === value);

  return (
    <div className={cn('relative', className)}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="glass ease-spring focus-visible:ring-brand focus-visible:ring-offset-canvas flex h-11 w-full items-center justify-between gap-2 rounded-md px-4 text-left text-[15px] transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <span className={cn('truncate', selected ? 'text-ink-1' : 'text-ink-3')}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDown
          className={cn(
            'text-ink-3 h-4 w-4 shrink-0 transition-transform duration-200',
            open && 'rotate-180',
          )}
        />
      </button>

      <PopupMenu open={open} onClose={() => setOpen(false)} anchorRef={buttonRef}>
        {options.length === 0 ? (
          <p className="text-ink-3 px-3 py-2.5 text-sm">{emptyLabel}</p>
        ) : (
          <ul role="listbox" aria-label={ariaLabel}>
            {options.map((o) => (
              <li key={o.value} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={value === o.value}
                  onClick={() => {
                    onChange(o.value);
                    setOpen(false);
                    buttonRef.current?.focus({ preventScroll: true });
                  }}
                  className="hover:bg-glass focus-visible:bg-glass flex w-full items-center justify-between gap-2 rounded-sm px-3 py-2.5 text-left transition-colors focus:outline-none"
                >
                  <span className="min-w-0">
                    <span className="text-ink-1 block truncate text-sm font-medium">{o.label}</span>
                    {o.sublabel && (
                      <span className="text-ink-3 block truncate text-xs">{o.sublabel}</span>
                    )}
                  </span>
                  {value === o.value && <Check className="text-brand h-4 w-4 shrink-0" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopupMenu>
    </div>
  );
}
