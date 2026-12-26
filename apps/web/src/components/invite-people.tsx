'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OrgRole } from '@bleachers/types';
import { ShareButton } from '@/components/share-button';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CopyButton } from '@/components/ui/copy-button';
import { Badge, Skeleton, Spinner } from '@/components/ui/misc';
import { Select } from '@/components/ui/select';
import { apiGet, apiPost, ApiError } from '@/lib/api';
import { inviteExpiry, inviteMessage, ROLE_SUMMARY } from '@/lib/invite';
import { ROLE_OPTIONS, roleLabel } from '@/lib/roles';
import { cn } from '@/lib/utils';

interface Invite {
  id: string;
  token: string;
  role: OrgRole;
  expiresAt: string;
}

/** Links that let people into the club. Owners only: the API refuses anyone else. */
export function InvitePeople({ orgId, club }: { orgId: string; club: string }) {
  const qc = useQueryClient();
  const key = ['org-invites', orgId];
  const [role, setRole] = useState<OrgRole>('SCORER');
  const invites = useQuery({
    queryKey: key,
    queryFn: () => apiGet<Invite[]>(`/api/orgs/${orgId}/invites`),
  });

  // Both show at once what the server just agreed to, rather than after another trip to it.
  const create = useMutation({
    mutationFn: () => apiPost<Invite>(`/api/orgs/${orgId}/invites`, { role }),
    onSuccess: async (made) => {
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<Invite[]>(key, (old) => old && [made, ...old]);
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const cancel = useMutation({
    mutationFn: (id: string) => apiPost(`/api/orgs/${orgId}/invites/${id}/revoke`),
    onSuccess: async (_, id) => {
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<Invite[]>(key, (old) => old?.filter((i) => i.id !== id));
      void qc.invalidateQueries({ queryKey: key });
    },
  });
  const failed = create.error ?? cancel.error;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invite people</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        <div className="flex gap-2">
          <Select
            value={role}
            options={ROLE_OPTIONS}
            aria-label="Invite role"
            onChange={(next) => setRole(next as OrgRole)}
            className="flex-1"
          />
          <Button
            onClick={() => {
              cancel.reset();
              create.mutate();
            }}
            disabled={create.isPending}
          >
            {create.isPending ? <Spinner /> : 'Create invite link'}
          </Button>
        </div>
        <p className="text-ink-3 text-xs">
          {ROLE_SUMMARY[role]} Anyone with the link can join, for two weeks.
        </p>
        {failed && (
          <p role="alert" className="text-negative text-sm">
            {failed instanceof ApiError
              ? failed.message
              : create.error
                ? 'Couldn’t create an invite. Check your signal and try again.'
                : 'Couldn’t cancel that invite. Check your signal and try again.'}
          </p>
        )}
        <p role="status" className={cn('text-ink-2 text-sm', !cancel.isSuccess && 'sr-only')}>
          {cancel.isSuccess && 'Invite cancelled. Its link no longer works.'}
        </p>

        {invites.isLoading ? (
          <Skeleton className="h-11 w-full" />
        ) : invites.isError && !invites.data ? (
          <p className="text-negative text-sm">Could not load invites.</p>
        ) : (
          !!invites.data?.length && (
            <ul className="divide-hairline border-hairline divide-y border-t">
              {invites.data.map((invite) => {
                const path = `/join/${invite.token}`;
                const url = `${window.location.origin}${path}`;
                const cancelling = cancel.isPending && cancel.variables === invite.id;
                return (
                  <li
                    key={invite.id}
                    aria-label={`${roleLabel(invite.role)} invite`}
                    className={cn('space-y-3 py-4 last:pb-0', cancelling && 'opacity-50')}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <Badge variant="outline">{roleLabel(invite.role)}</Badge>
                      <p className="text-ink-2 text-xs">{inviteExpiry(invite.expiresAt)}</p>
                    </div>
                    <p className="text-ink-2 select-all break-all text-sm">{url}</p>
                    <div className="flex items-center gap-2">
                      <ShareButton
                        path={path}
                        title={`Join ${club}`}
                        text={inviteMessage({ club, ...invite })}
                        label="Share invite"
                        variant="glass"
                        className="min-w-0 flex-1"
                      />
                      <CopyButton text={url} />
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-negative px-3"
                        aria-label="Cancel invite"
                        disabled={cancelling}
                        onClick={() => {
                          create.reset();
                          cancel.mutate(invite.id);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        )}
      </CardContent>
    </Card>
  );
}
