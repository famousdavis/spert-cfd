// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// The wait before a cloud transaction runs again (see cloud-transaction.ts): the SDK's own (ExponentialBackoff, read at
// firebase 12.12.1). About 1 s before the second run and half as much again before each one after it, up to half more or
// less, less the time the last run itself took (none, as in the SDK, when the clock was set back meanwhile: the wait would
// grow by as much). In a file of its own so that a test of something else can leave it out.

const FIRST_WAIT_MS = 1_000;
const WAIT_FACTOR = 1.5;

/** Resolves when it is time for the run after `run` (1 for the first), which began at `startedAt`. */
export function waitToRunAgain(run: number, startedAt: number): Promise<void> {
  const baseMs = FIRST_WAIT_MS * Math.pow(WAIT_FACTOR, run - 1);
  const waitMs = Math.floor(baseMs * (0.5 + Math.random())) - Math.max(0, Date.now() - startedAt);
  return new Promise((resolve) => { setTimeout(resolve, Math.max(0, waitMs)); });
}
