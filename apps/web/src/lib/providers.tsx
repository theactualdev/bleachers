'use client';

import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { forgetKept, restoreKept } from './offline/kept';
import { forgetPages } from './offline/pages';
import { flushQueue, queueSize } from './offline/queue';
import { useOrgStore } from './org-store';
import { useConnectivity } from './store';
import { supabase } from './supabase';

/**
 * App-wide providers: React Query, service-worker registration, and the background sync loop
 * that drains the offline event queue whenever connectivity returns.
 */
export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 10_000, retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );
  const { setOnline, setPending, setSyncing } = useConnectivity();

  useEffect(() => {
    // Register the service worker for offline app-shell + installability.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* PWA is progressive — ignore registration failures. */
      });
    }

    async function sync() {
      if (!navigator.onLine) return;
      setSyncing(true);
      const reconciled = await flushQueue();
      setSyncing(false);
      if (reconciled > 0) {
        setPending(await queueSize());
        // Nudge queries to refetch fresh derived stats after a sync.
        client.invalidateQueries();
      }
    }

    async function refreshPending() {
      setPending(await queueSize());
    }

    const onOnline = () => {
      setOnline(true);
      void sync();
    };
    const onOffline = () => setOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    setOnline(navigator.onLine);
    void refreshPending();
    void sync();
    const interval = setInterval(sync, 15_000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(interval);
    };
  }, [client, setOnline, setPending, setSyncing]);

  useEffect(() => {
    restoreKept(client).catch(() => {
      /* Nothing kept, or storage is blocked: everything is fetched, as it would have been. */
    });
    // Whoever has the phone next shouldn't find the club on it.
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_OUT') return;
      client.clear();
      useOrgStore.getState().setMemberships([]);
      void Promise.allSettled([forgetKept(), forgetPages()]);
    });
    return () => data.subscription.unsubscribe();
  }, [client]);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
