'use client';

import Link from 'next/link';
import * as React from 'react';
import { Check, ChevronDown, LogOut, Settings } from 'lucide-react';
import type { MembershipInfo } from '@bleachers/types';
import { signOut, useSession } from '@/lib/auth-client';
import { useMe } from '@/lib/hooks';
import { useActiveOrgId, useOrgStore } from '@/lib/org-store';
import { Button, buttonVariants } from '@/components/ui/button';
import { PopupMenu } from '@/components/ui/popup-menu';
import { roleLabel } from '@/lib/roles';
import { cn } from '@/lib/utils';

/**
 * Sticky glass header. `eyebrow` sets the small tracked label above the title;
 * `title` uses the condensed display face for athletic presence. When the
 * signed-in user belongs to more than one club, the eyebrow slot becomes a
 * switcher between them instead of static text. Club settings (invites, logo,
 * the public page) are always one tap away, for a club of one as much as for many.
 */
export function PageHeader({
  title,
  eyebrow,
  action,
}: {
  title: string;
  eyebrow?: string;
  action?: React.ReactNode;
}) {
  const { data } = useSession();
  const { data: me } = useMe();
  const activeOrgId = useActiveOrgId();
  const setActiveOrg = useOrgStore((s) => s.setActiveOrg);
  const memberships = me?.memberships ?? [];
  const active = memberships.find((m) => m.orgId === activeOrgId);

  return (
    <header className="glass sticky top-0 z-10 mb-2 flex items-center justify-between gap-3 rounded-b-2xl border-x-0 border-t-0 px-5 py-4">
      <div className="min-w-0">
        {memberships.length > 1 ? (
          <OrgSwitcher
            memberships={memberships}
            activeOrgId={activeOrgId}
            fallback={eyebrow}
            onSelect={setActiveOrg}
          />
        ) : (
          (active?.orgName ?? eyebrow) && (
            <p className="text-eyebrow text-ink-3">{active?.orgName ?? eyebrow}</p>
          )
        )}
        <Link href="/" className="min-w-0">
          <h1 className="font-display text-ink-1 truncate text-2xl font-bold uppercase tracking-tight">
            {title}
          </h1>
        </Link>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {action}
        {data && active && (
          <Link
            href="/org"
            aria-label="Club settings"
            className={buttonVariants({ variant: 'ghost', size: 'icon' })}
          >
            <Settings className="h-[18px] w-[18px]" />
          </Link>
        )}
        {data && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Sign out"
            onClick={() => signOut()}
            title={data.user.email}
          >
            <LogOut className="h-[18px] w-[18px]" />
          </Button>
        )}
      </div>
    </header>
  );
}

/** The club's name, as the button that switches to another of the user's clubs. */
function OrgSwitcher({
  memberships,
  activeOrgId,
  fallback,
  onSelect,
}: {
  memberships: MembershipInfo[];
  activeOrgId: string | null;
  fallback?: string;
  onSelect: (orgId: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const active = memberships.find((m) => m.orgId === activeOrgId);

  return (
    <div className="-ml-0.5">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Switch club"
        onClick={() => setOpen((o) => !o)}
        className="text-eyebrow text-ink-3 hover:text-ink-1 ease-spring flex items-center gap-1 rounded-sm px-0.5 transition-colors duration-200"
      >
        <span className="truncate">{active?.orgName ?? fallback ?? 'Choose a club'}</span>
        <ChevronDown
          className={cn('h-3 w-3 shrink-0 transition-transform duration-200', open && 'rotate-180')}
        />
      </button>

      <PopupMenu open={open} onClose={() => setOpen(false)} anchorRef={buttonRef} width={240}>
        <ul role="listbox" aria-label="Your clubs">
          {memberships.map((m) => (
            <li key={m.orgId} role="presentation">
              <button
                type="button"
                role="option"
                aria-selected={m.orgId === activeOrgId}
                onClick={() => {
                  onSelect(m.orgId);
                  setOpen(false);
                  buttonRef.current?.focus({ preventScroll: true });
                }}
                className="hover:bg-glass focus-visible:bg-glass flex w-full items-center justify-between gap-2 rounded-sm px-3 py-2.5 text-left transition-colors focus:outline-none"
              >
                <span className="min-w-0">
                  <span className="text-ink-1 block truncate text-sm font-medium">{m.orgName}</span>
                  <span className="text-ink-3 block truncate text-xs">{roleLabel(m.role)}</span>
                </span>
                {m.orgId === activeOrgId && <Check className="text-brand h-4 w-4 shrink-0" />}
              </button>
            </li>
          ))}
        </ul>
        <Link
          href="/org"
          onClick={() => setOpen(false)}
          className="hover:bg-glass text-ink-2 border-hairline mt-1 block truncate border-t px-3 py-2.5 text-left text-sm transition-colors"
        >
          Club settings
        </Link>
      </PopupMenu>
    </div>
  );
}
