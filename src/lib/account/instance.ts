// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The Firestore instance this session uses (v0.27.0). An ending replaces it: the
 * SDK keeps each person's unsent writes in memory and would send them if the
 * same person signed in again in this page.
 *
 * ⚠️ Read `currentDb()` at each call, never into a module constant: an ended
 * instance refuses everything.
 */
import { initializeFirestore, memoryLocalCache, terminate, type Firestore } from 'firebase/firestore';
import { db } from '@/lib/firebase';

let replaced: Firestore | null = null;

/** Null in a build with no Firebase. */
export const currentDb = (): Firestore | null => replaced ?? db;

/**
 * End the instance and open a new one in its place, now.
 * ⚠️ `terminate()` is called and NEVER awaited: with a commit unanswered it does not settle.
 */
export function replaceFirestore(): void {
  const ended = currentDb();
  if (!ended) return;
  terminate(ended).catch((err: unknown) => {
    console.error('Ending the Firestore instance failed:', (err as { code?: string }).code ?? 'unknown');
  });
  // The cache is this page's memory, as in lib/firebase.ts.
  replaced = initializeFirestore(ended.app, { localCache: memoryLocalCache() });
}
