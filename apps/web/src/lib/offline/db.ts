'use client';

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { RecordEventInput } from '@bleachers/types';
import type { QueuedClockAction } from '../match-clock';

/** A queued event awaiting sync to the server. */
export interface QueuedEvent extends RecordEventInput {
  /** Local bookkeeping. */
  queuedAt: number;
  attempts: number;
  /** Set just before it's sent: from then on the server may have it, answer or no answer. */
  sent?: boolean;
}

/** A removal (void) of an event the server has, or may have, awaiting the server. */
export interface QueuedVoid {
  eventId: string;
  matchId: string;
  queuedAt: number;
}

interface BleachersDB extends DBSchema {
  eventQueue: {
    key: string; // event id (UUID) — idempotency key
    value: QueuedEvent;
    indexes: { 'by-match': string };
  };
  voidQueue: {
    key: string; // the voided event's id: removing it twice is still one removal
    value: QueuedVoid;
    indexes: { 'by-match': string };
  };
  clockQueue: {
    key: string; // a local id; sent in the order they were tapped
    value: QueuedClockAction;
    indexes: { 'by-match': string };
  };
}

let dbPromise: Promise<IDBPDatabase<BleachersDB>> | null = null;

export function getDb(): Promise<IDBPDatabase<BleachersDB>> {
  if (typeof window === 'undefined') {
    throw new Error('IndexedDB is only available in the browser');
  }
  dbPromise ??= openDB<BleachersDB>('bleachers', 3, {
    // Stepwise, so a phone still on version 1 (with events queued in it) keeps them.
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const events = db.createObjectStore('eventQueue', { keyPath: 'id' });
        events.createIndex('by-match', 'matchId');
      }
      if (oldVersion < 2) {
        const voids = db.createObjectStore('voidQueue', { keyPath: 'eventId' });
        voids.createIndex('by-match', 'matchId');
      }
      if (oldVersion < 3) {
        const clock = db.createObjectStore('clockQueue', { keyPath: 'id' });
        clock.createIndex('by-match', 'matchId');
      }
    },
  });
  return dbPromise;
}
