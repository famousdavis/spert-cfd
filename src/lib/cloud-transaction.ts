// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Every cloud transaction but the save queue's own (`send` in firestore-driver.ts) runs here (v0.27.0; guarded by
// run-transaction-guard.test.ts). GanttApp's helper (its v0.40.1), code unchanged.
//
// Why not the SDK's own runTransaction: with an attempt left, it asks whether a failure is worth running again, and that
// question throws on a code it does not know. Offline, or just woken, with the sign-in token run out, the code is
// `auth/network-request-failed`. The transaction then never answers, and one that only writes ends the whole Firestore
// client of the tab. With one attempt the SDK never asks; it rejects with the code, and what it would have run again is
// run again here: the same codes, as many runs, after the same waits. Any other code rejects at once. (Read at firebase
// 12.12.1: TransactionRunner and isPermanentError.)

import { runTransaction, type Firestore, type Transaction } from 'firebase/firestore';
import { waitToRunAgain } from './cloud-transaction-wait';

const MAX_RUNS = 5;
const RUN_AGAIN = new Set<unknown>([
  'aborted', 'failed-precondition', 'already-exists', 'cancelled', 'unknown', 'deadline-exceeded',
  'resource-exhausted', 'internal', 'unavailable', 'unauthenticated',
]);

export async function runCloudTransaction<T>(db: Firestore, update: (tx: Transaction) => Promise<T>): Promise<T> {
  for (let run = 1; ; run++) {
    const startedAt = Date.now();
    // Outside the `try`: an instance ended during a wait throws here, and running that again is useless.
    const answer = runTransaction(db, update, { maxAttempts: 1 });
    try {
      return await answer;
    } catch (error) {
      if (run === MAX_RUNS || !RUN_AGAIN.has((error as { code?: unknown } | null)?.code)) throw error;
    }
    await waitToRunAgain(run, startedAt);
  }
}
