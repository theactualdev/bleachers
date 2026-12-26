'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { InvitePreview, OrgRole } from '@bleachers/types';
import { API_URL } from '@/lib/api-url';
import { apiPost, ApiError } from '@/lib/api';
import { useSession } from '@/lib/auth-client';
import { inviteProblem } from '@/lib/invite';
import { useOrgStore } from '@/lib/org-store';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Logo } from '@/components/ui/logo';
import { Skeleton, Spinner } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

type AcceptResult = { orgId: string; role: OrgRole; alreadyMember: boolean };

function JoinScreen({ token }: { token: string }) {
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState('');
  const { data: session, isPending } = useSession();
  const setActiveOrg = useOrgStore((s) => s.setActiveOrg);
  const qc = useQueryClient();
  const router = useRouter();

  // Only the server's own answer says an invite is dead: no signal, or a server that's down, says
  // nothing about it.
  const {
    data: preview,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['invite', token],
    queryFn: async () => {
      const res = await fetch(`${API_URL}/api/invites/${encodeURIComponent(token)}`);
      if (!res.ok) throw new Error(`Invite check failed (${res.status})`);
      return (await res.json()) as InvitePreview;
    },
    // It may have been cancelled since it was last opened.
    staleTime: 0,
  });

  async function join() {
    setJoining(true);
    setError('');
    try {
      const result = await apiPost<AcceptResult>(`/api/invites/${token}/accept`);
      setActiveOrg(result.orgId);
      await qc.invalidateQueries({ queryKey: ['me'] });
      router.replace('/');
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : 'Couldn’t join. Check your signal and try again.',
      );
      setJoining(false);
    }
  }

  const loading = isPending || (!preview && isFetching);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6">
      <div className="text-center">
        <Logo size={64} className="mx-auto mb-4" priority />
        <h1 className="font-display text-ink-1 text-3xl font-bold uppercase tracking-tight">
          Bleachers
        </h1>
      </div>

      <Card className="w-full max-w-sm">
        <CardContent className="space-y-4 pt-6">
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="mx-auto h-4 w-2/3" />
              <Skeleton className="mx-auto h-7 w-4/5" />
              <Skeleton className="h-11 w-full" />
            </div>
          ) : !preview ? (
            <Message
              title="Couldn’t check this invite"
              hint="Check your signal and try again. The invite may still be good."
            >
              <Button className="w-full" onClick={() => void refetch()}>
                Try again
              </Button>
            </Message>
          ) : !preview.valid ? (
            <Message {...inviteProblem(preview.reason)}>
              <Link href="/" className={cn(buttonVariants({ variant: 'glass' }), 'w-full')}>
                Go to Bleachers
              </Link>
            </Message>
          ) : !session ? (
            <>
              <div className="text-center">
                <p className="text-ink-2 text-sm">You&rsquo;ve been invited to join</p>
                <p className="font-display text-ink-1 text-2xl font-bold tracking-tight">
                  {preview.orgName}
                </p>
                <p className="text-ink-3 text-eyebrow mt-1">{preview.role.toLowerCase()}</p>
              </div>
              <Link href={`/login?next=${encodeURIComponent(`/join/${token}`)}`}>
                <Button className="w-full">Sign in to join</Button>
              </Link>
            </>
          ) : (
            <>
              <div className="text-center">
                <p className="text-ink-2 text-sm">You&rsquo;ve been invited to join</p>
                <p className="font-display text-ink-1 text-2xl font-bold tracking-tight">
                  {preview.orgName}
                </p>
              </div>
              {error && <p className="text-negative text-center text-sm">{error}</p>}
              <Button className="w-full" onClick={join} disabled={joining}>
                {joining && <Spinner />}
                Join {preview.orgName} as {preview.role.toLowerCase()}
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** In place of an invite: what's wrong, what to do about it, and a button that does it. */
function Message({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-5 text-center">
      <div className="space-y-1.5">
        <h2 className="text-ink-1 text-lg font-semibold">{title}</h2>
        <p className="text-ink-2 text-sm leading-relaxed">{hint}</p>
      </div>
      {children}
    </div>
  );
}

export default function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  return <JoinScreen token={token} />;
}
