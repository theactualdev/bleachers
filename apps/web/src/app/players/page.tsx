'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { AuthGate } from '@/components/auth-gate';
import { PageHeader } from '@/components/page-header';
import { usePlayers, useTeamMemberships } from '@/lib/hooks';
import { searchPlayers, teamsLine } from '@/lib/player-search';
import { Card } from '@/components/ui/card';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { QueryErrorState } from '@/components/ui/query-error';

function PlayersScreen() {
  const { data: players, isLoading, isError, error, refetch } = usePlayers();
  const { byPlayer, complete } = useTeamMemberships();
  const [query, setQuery] = useState('');
  const found = searchPlayers(players ?? [], byPlayer, query);

  return (
    <>
      <PageHeader title="Players" />
      <div className="space-y-4 p-4">
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-[58px] w-full" />
            <Skeleton className="h-[58px] w-full" />
            <Skeleton className="h-[58px] w-full" />
          </div>
        ) : isError && !players ? (
          <QueryErrorState what="players" error={error} onRetry={() => refetch()} />
        ) : players && players.length === 0 ? (
          <EmptyState title="No players yet" hint="Players join when you register a team." />
        ) : (
          <>
            <div className="relative">
              <Search
                aria-hidden
                className="text-ink-3 pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2"
              />
              <Input
                type="search"
                aria-label="Search players"
                placeholder="Name, team or shirt number…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-11"
              />
            </div>
            <p role="status" className="text-eyebrow text-ink-3 px-1">
              {found.length} {found.length === 1 ? 'player' : 'players'}
            </p>
            {found.length === 0 ? (
              <EmptyState
                title="No players found"
                hint={`Nobody fits “${query.trim()}”. Try part of a name, or a team.`}
                action={
                  <Button variant="glass" onClick={() => setQuery('')}>
                    Clear search
                  </Button>
                }
              />
            ) : (
              <div className="flex flex-col gap-2.5">
                {/* flex + gap for the same reason as the teams list: `space-y` sets
                    margin-top, which has no effect on the inline <a> Link renders. */}
                {found.map((p) => {
                  const teams = byPlayer.get(p.id) ?? [];
                  return (
                    <Link key={p.id} href={`/players/${p.id}`}>
                      <Card className="ease-spring flex items-center gap-3 p-3 transition-all duration-200 active:scale-[0.99]">
                        <Avatar src={p.photo} name={p.name} />
                        <span className="min-w-0 flex-1">
                          <span className="text-ink-1 block truncate font-semibold">{p.name}</span>
                          {/* Holds its line until the squads are in, so nothing jumps, and no one
                              is called teamless on a guess. */}
                          <span className="text-ink-3 block truncate text-xs">
                            {teams.length > 0 || complete ? teamsLine(teams) : '\u00a0'}
                          </span>
                        </span>
                      </Card>
                    </Link>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

export default function PlayersPage() {
  return (
    <AuthGate>
      <PlayersScreen />
    </AuthGate>
  );
}
