'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';

/**
 * Shares a page of this site the way the phone shares anything: the share sheet, so a scorer can
 * send a match straight to the team's parents' group. Where there's no share sheet (most desktop
 * browsers), it copies the link and says so.
 *
 * With `label` it's a text button; without, an icon button named by `ariaLabel`.
 */
export function ShareButton({
  path,
  title,
  text,
  label,
  ariaLabel,
  variant,
  size,
  className,
}: {
  /** The page to share, from the site root, e.g. `/m/<id>`. */
  path: string;
  title: string;
  /** The message sent with the link. */
  text: string;
  label?: string;
  ariaLabel?: string;
  variant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function share() {
    const url = new URL(path, window.location.origin).toString();
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (error) {
        // Closing the sheet without picking anything isn't a failure.
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // No share sheet and no clipboard: open the page, so the link is at least to hand.
      window.open(url, '_blank', 'noopener');
      return;
    }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2500);
  }

  const Icon = copied ? Check : Share2;
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={className}
        aria-label={label ? undefined : copied ? 'Link copied' : ariaLabel}
        onClick={() => void share()}
      >
        <Icon className="h-4 w-4" />
        {label && (copied ? 'Link copied' : label)}
      </Button>
      <span role="status" className="sr-only">
        {copied ? 'Link copied' : ''}
      </span>
    </>
  );
}
