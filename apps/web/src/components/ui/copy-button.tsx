'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Copies a link, for wherever the share sheet doesn't reach. */
export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard permission denied: the link is written out beside this, to select by hand */
    }
  }
  return (
    <Button
      type="button"
      variant="glass"
      size="icon"
      className="shrink-0"
      onClick={copy}
      aria-label={copied ? 'Link copied' : 'Copy link'}
    >
      {copied ? <Check className="text-live h-4 w-4" /> : <Copy className="h-4 w-4" />}
    </Button>
  );
}
