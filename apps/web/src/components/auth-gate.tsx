'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/auth-client';
import { ApiError } from '@/lib/api';
import { useMe } from '@/lib/hooks';
import { useActiveOrgId } from '@/lib/org-store';
import { Logo } from '@/components/ui/logo';
import { Spinner } from '@/components/ui/misc';
import { QueryErrorState } from '@/components/ui/query-error';

/**
 * Where signed-out visitors get sent. Set NEXT_PUBLIC_WAITLIST_MODE=on in Vercel
 * to make the waitlist the front door before launch.
 *
 * /login is never blocked, only unlinked — it stays reachable by direct URL, so
 * this can't lock you out of your own app the way a hard redirect would.
 */
const SIGNED_OUT_DESTINATION =
  process.env.NEXT_PUBLIC_WAITLIST_MODE === 'on' ? '/waitlist' : '/login';

/** Branded hold screen — signing in should never look like a blank app. */
function Loading({ label }: { label: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6">
      <Logo size={56} alt="Bleachers" priority />
      <div className="text-ink-3 flex items-center gap-2 text-sm">
        <Spinner />
        {label}
      </div>
    </div>
  );
}

/**
 * Client-side guard for app pages. Redirects to /login when there is no session,
 * and holds until the active club is resolved.
 *
 * That second part matters: every org-scoped query is `enabled: !!orgId`, and a
 * disabled query reports `isLoading: false` with no data — so without this gate
 * screens race past their own loading states and render as blank.
 */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const { data, isPending } = useSession();
  const router = useRouter();
  const { data: me, isError: meFailed, error: meError, refetch } = useMe();
  const activeOrgId = useActiveOrgId();

  useEffect(() => {
    if (!isPending && !data) router.replace(SIGNED_OUT_DESTINATION);
  }, [isPending, data, router]);

  if (isPending) return <Loading label="Getting things ready…" />;
  if (!data) return null;

  // Hearing nothing back is no reason to take a match away from the person scoring it, as long as
  // the phone knows their club from last time. Being turned away is.
  const turnedAway = meError instanceof ApiError && [401, 403].includes(meError.status);
  if (meFailed && (turnedAway || !activeOrgId)) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <QueryErrorState what="your account" error={meError} onRetry={() => refetch()} />
      </div>
    );
  }

  if (me && me.memberships.length === 0) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <QueryErrorState
          what="your club"
          error={new Error('This account isn’t in a club yet.')}
          onRetry={() => refetch()}
        />
      </div>
    );
  }

  if (!activeOrgId) return <Loading label="Loading your matches…" />;

  return <>{children}</>;
}
