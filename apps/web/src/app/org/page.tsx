'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import type { Organization, OrgRole } from '@bleachers/types';
import { AuthGate } from '@/components/auth-gate';
import { InvitePeople } from '@/components/invite-people';
import { PageHeader } from '@/components/page-header';
import { RemoveMemberSheet } from '@/components/remove-member-sheet';
import { ShareButton } from '@/components/share-button';
import { apiGet, apiPatch, ApiError } from '@/lib/api';
import { API_URL } from '@/lib/api-url';
import { useMe } from '@/lib/hooks';
import { useActiveOrgId } from '@/lib/org-store';
import { ROLE_OPTIONS, roleLabel } from '@/lib/roles';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CopyButton } from '@/components/ui/copy-button';
import { ImagePicker } from '@/components/ui/image-picker';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge, EmptyState, Skeleton, Spinner } from '@/components/ui/misc';
import { cn } from '@/lib/utils';

interface OrgMemberRow {
  id: string;
  orgId: string;
  userId: string;
  role: OrgRole;
  createdAt: string;
  user: { id: string; email: string | null; name: string | null; image: string | null };
}

function errorMessage(e: unknown, fallback: string) {
  return e instanceof ApiError ? e.message : fallback;
}

// ── Locally-scoped queries (per the plan, these live in this page's module) ──
function useOrgMembers(orgId: string | null) {
  return useQuery({
    queryKey: ['org-members', orgId],
    queryFn: () => apiGet<OrgMemberRow[]>(`/api/orgs/${orgId}/members`),
    enabled: !!orgId,
  });
}

/**
 * There is no "get one org" endpoint, so the current public/private state is
 * inferred from whether the public profile endpoint answers for this slug.
 */
function usePublicStatus(slug: string | undefined) {
  return useQuery({
    queryKey: ['org-public-check', slug],
    queryFn: async () => {
      const res = await fetch(`${API_URL}/api/public/orgs/${slug}`, { cache: 'no-store' });
      return res.ok;
    },
    enabled: !!slug,
  });
}

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'ease-spring rounded-pill relative h-7 w-12 shrink-0 transition-colors duration-200 disabled:opacity-40',
        checked ? 'bg-brand' : 'glass',
      )}
    >
      <span
        className={cn(
          // Anchored at the track's left edge: 2px in, and 20px further when on, inside the 48px track.
          'ease-spring shadow-button absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white transition-transform duration-200',
          checked ? 'translate-x-5' : 'translate-x-0',
        )}
      />
    </button>
  );
}

function OrgSettingsScreen() {
  const { data: me } = useMe();
  const orgId = useActiveOrgId();
  const qc = useQueryClient();
  const active = me?.memberships.find((m) => m.orgId === orgId);
  const isOwner = active?.role === 'OWNER';

  const { data: members, isLoading: membersLoading, isError: membersError } = useOrgMembers(orgId);
  const { data: isPublic, isLoading: publicLoading } = usePublicStatus(
    isOwner ? active?.slug : undefined,
  );

  // ── Rename ───────────────────────────────────────────────────────────────
  const [name, setName] = useState('');
  useEffect(() => {
    if (active?.orgName) setName(active.orgName);
  }, [active?.orgName]);

  const renameOrg = useMutation({
    mutationFn: (newName: string) =>
      apiPatch<Organization>(`/api/orgs/${orgId}`, { name: newName }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });

  // ── Logo ─────────────────────────────────────────────────────────────────
  const [logo, setLogo] = useState<string | null>(null);
  const updateLogo = useMutation({
    mutationFn: (url: string | null) => apiPatch<Organization>(`/api/orgs/${orgId}`, { logo: url }),
    onSuccess: (org) => {
      setLogo(org.logo);
      qc.invalidateQueries({ queryKey: ['me'] });
    },
  });

  // ── Public toggle ────────────────────────────────────────────────────────
  const togglePublic = useMutation({
    mutationFn: (next: boolean) => apiPatch<Organization>(`/api/orgs/${orgId}`, { isPublic: next }),
    onSuccess: (org) => qc.setQueryData(['org-public-check', org.slug], org.isPublic),
  });
  const displayPublic = togglePublic.isPending
    ? (togglePublic.variables ?? false)
    : (isPublic ?? false);
  // Safe: this screen only ever mounts client-side, behind AuthGate.
  const origin = window.location.origin;

  // ── Members ──────────────────────────────────────────────────────────────
  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: OrgRole }) =>
      apiPatch(`/api/orgs/${orgId}/members/${userId}`, { role }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['org-members', orgId] });
      qc.invalidateQueries({ queryKey: ['me'] });
    },
  });

  const owners = members?.filter((m) => m.role === 'OWNER').length ?? 0;
  const [removing, setRemoving] = useState<{ userId: string; label: string; isMe: boolean } | null>(
    null,
  );
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);

  const loading = !me || !orgId || membersLoading;

  return (
    <>
      <PageHeader title="Settings" />
      <div className="space-y-4 px-4 py-2">
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-[100px] w-full" />
            <Skeleton className="h-[60px] w-full" />
            <Skeleton className="h-[60px] w-full" />
          </div>
        ) : (
          <>
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="truncate">{active?.orgName ?? 'Your club'}</CardTitle>
                    <p className="text-ink-3 mt-1 text-xs">Your role</p>
                  </div>
                  {active && <Badge variant="outline">{roleLabel(active.role)}</Badge>}
                </div>
              </CardHeader>
            </Card>

            {isOwner && (
              <Card>
                <CardHeader>
                  <CardTitle>Club name</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-3">
                    <ImagePicker
                      value={logo}
                      onChange={(url) => updateLogo.mutate(url)}
                      shape="square"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
                      <Input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        aria-label="Club name"
                      />
                      <Button
                        onClick={() => renameOrg.mutate(name.trim())}
                        disabled={
                          renameOrg.isPending || !name.trim() || name.trim() === active?.orgName
                        }
                      >
                        {renameOrg.isPending ? <Spinner /> : 'Save'}
                      </Button>
                    </div>
                  </div>
                  {renameOrg.isError && (
                    <p className="text-negative text-sm">
                      {errorMessage(renameOrg.error, 'Could not rename the club')}
                    </p>
                  )}
                  {updateLogo.isError && (
                    <p className="text-negative text-sm">
                      {errorMessage(updateLogo.error, 'Could not update the logo')}
                    </p>
                  )}
                </CardContent>
              </Card>
            )}

            {isOwner && (
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <CardTitle>Public page</CardTitle>
                      <p className="text-ink-2 mt-1 text-sm">
                        Anyone with the link can view your teams and match results.
                      </p>
                    </div>
                    <Toggle
                      label="Public page"
                      checked={displayPublic}
                      disabled={publicLoading || togglePublic.isPending}
                      onChange={(next) => togglePublic.mutate(next)}
                    />
                  </div>
                </CardHeader>
                {displayPublic && active?.slug && (
                  <CardContent className="space-y-3 pt-0">
                    <p className="text-ink-2 select-all break-all text-sm">
                      {origin}/o/{active.slug}
                    </p>
                    <div className="flex items-center gap-2">
                      <ShareButton
                        path={`/o/${active.slug}`}
                        title={active.orgName}
                        text={`Results, fixtures and teams for ${active.orgName}, on Bleachers.`}
                        label="Share page"
                        variant="glass"
                        className="flex-1"
                      />
                      <CopyButton text={`${origin}/o/${active.slug}`} />
                    </div>
                  </CardContent>
                )}
                {togglePublic.isError && (
                  <CardContent className="pt-0">
                    <p className="text-negative text-sm">
                      {errorMessage(togglePublic.error, 'Could not update visibility')}
                    </p>
                  </CardContent>
                )}
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Members</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-0">
                {membersError ? (
                  <p className="text-negative text-sm">Could not load members.</p>
                ) : members && members.length === 0 ? (
                  <EmptyState title="No members yet" />
                ) : (
                  members?.map((m) => {
                    // Blank, not missing, for anyone who signed up with an email address.
                    const label = m.user.name?.trim() || m.user.email || 'Member';
                    const isMe = m.userId === me?.id;
                    // The API won't let a club lose its last owner, so neither way out is offered.
                    const onlyOwner = m.role === 'OWNER' && owners === 1;
                    return (
                      <div
                        key={m.id}
                        className="border-hairline flex flex-wrap items-center gap-3 border-b pb-3 last:border-b-0 last:pb-0"
                      >
                        <div className="glass font-display text-ink-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold">
                          {label.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-ink-1 truncate text-sm font-semibold">{label}</p>
                          {isMe ? (
                            <p className="text-ink-3 text-xs">You</p>
                          ) : (
                            m.user.email &&
                            m.user.email !== label && (
                              <p className="text-ink-3 truncate text-xs">{m.user.email}</p>
                            )
                          )}
                        </div>
                        {isOwner && !onlyOwner ? (
                          // On a line of their own on a phone, or there’s no room for the name.
                          <div className="flex w-full items-center gap-2 pl-12 sm:w-auto sm:pl-0">
                            <Select
                              value={m.role}
                              options={ROLE_OPTIONS}
                              aria-label={`Role for ${label}`}
                              onChange={(role) =>
                                changeRole.mutate({ userId: m.userId, role: role as OrgRole })
                              }
                              className="flex-1 sm:w-32 sm:flex-none"
                            />
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={isMe ? 'Leave this club' : `Remove ${label}`}
                              onClick={() => {
                                setRemoving({ userId: m.userId, label, isMe });
                                setConfirmingRemoval(true);
                              }}
                            >
                              <Trash2 className="text-negative h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <Badge variant="outline" className="shrink-0">
                            {roleLabel(m.role)}
                          </Badge>
                        )}
                      </div>
                    );
                  })
                )}
                {isOwner && owners === 1 && (members?.length ?? 0) > 1 && (
                  <p className="text-ink-3 text-xs">Make someone else an owner before you leave.</p>
                )}
                {changeRole.isError && (
                  <p className="text-negative text-sm">
                    {errorMessage(changeRole.error, 'Could not update member')}
                  </p>
                )}
              </CardContent>
            </Card>

            {isOwner && active && (
              <InvitePeople key={active.orgId} orgId={active.orgId} club={active.orgName} />
            )}
          </>
        )}
      </div>
      {orgId && active && (
        <RemoveMemberSheet
          orgId={orgId}
          club={active.orgName}
          member={removing}
          open={confirmingRemoval}
          onClose={() => setConfirmingRemoval(false)}
        />
      )}
    </>
  );
}

export default function OrgPage() {
  return (
    <AuthGate>
      <OrgSettingsScreen />
    </AuthGate>
  );
}
