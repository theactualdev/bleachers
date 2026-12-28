'use client';

import { useEffect } from 'react';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import { storedSession } from '../supabase';

/**
 * The last copy of what a scorer needs (the match, its events, the names, the list it's opened
 * from), kept on the phone so the app can start again with no signal. Not a cache to lean on:
 * whatever the server says replaces it as soon as there's an answer.
 */

interface KeptDB extends DBSchema {
  answers: {
    key: string;
    value: { id: string; key: unknown[]; data: unknown; at: number };
  };
}

let dbPromise: Promise<IDBPDatabase<KeptDB>> | null = null;

// Apart from the queue's database: adding this there would make it wait to open for as long as
// another tab had last week's app in it, and events recorded meanwhile with it.
const getDb = () =>
  (dbPromise ??= openDB<KeptDB>('bleachers-kept', 1, {
    upgrade: (db) => void db.createObjectStore('answers', { keyPath: 'id' }),
  }));

/** Long enough for any match, short enough not to pile up. */
const KEEP_FOR_MS = 2 * 24 * 60 * 60_000;

export async function keep(key: QueryKey, data: unknown, at: number): Promise<void> {
  // A last answer landing just after signing out must not put the club back on the phone.
  if (!storedSession()) return;
  const db = await getDb();
  await db.put('answers', { id: JSON.stringify(key), key: [...key], data, at });
}

/** Puts what was kept in front of the app, except where it already has something newer. */
export async function restoreKept(client: QueryClient): Promise<void> {
  const db = await getDb();
  for (const row of await db.getAll('answers')) {
    if (Date.now() - row.at > KEEP_FOR_MS) {
      await db.delete('answers', row.id);
    } else if ((client.getQueryState(row.key)?.dataUpdatedAt ?? 0) < row.at) {
      client.setQueryData(row.key, row.data, { updatedAt: row.at });
    }
  }
}

export async function forgetKept(): Promise<void> {
  const db = await getDb();
  await db.clear('answers');
}

/** Keeps this answer on the phone, and each newer one after it. */
export function useKeep(key: QueryKey, data: unknown, at: number) {
  const id = JSON.stringify(key);
  useEffect(() => {
    if (data === undefined) return;
    // Full or blocked storage costs the scorer nothing until they reload.
    keep(JSON.parse(id) as QueryKey, data, at).catch(() => {});
  }, [id, data, at]);
}
