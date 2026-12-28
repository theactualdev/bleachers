'use client';

import { create } from 'zustand';

interface ConnectivityState {
  online: boolean;
  pending: number;
  syncing: boolean;
  setOnline: (online: boolean) => void;
  setPending: (pending: number) => void;
  setSyncing: (syncing: boolean) => void;
}

export const useConnectivity = create<ConnectivityState>((set) => ({
  // As the page was built, even when it opens with no signal: React needs its first drawing to match.
  // `Providers` puts it right straight after.
  online: true,
  pending: 0,
  syncing: false,
  setOnline: (online) => set({ online }),
  setPending: (pending) => set({ pending }),
  setSyncing: (syncing) => set({ syncing }),
}));
