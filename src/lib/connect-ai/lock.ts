// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * One tab runs Connect AI (v0.28.0). It holds this lock from before its session is created, or checked, until the
 * session ends or the tab goes; the browser lets go of the lock of a tab that crashed.
 */
const NAME = 'spertcfd-ai';
export type LetGo = () => void;

const webLocks = (): LockManager | undefined => (typeof navigator === 'undefined' ? undefined : navigator.locks);
/** Without Web Locks a session can start, but another tab or a reload cannot take it over. */
export const hasLocks = (): boolean => webLocks() !== undefined;

function take(locks: LockManager, options: LockOptions): Promise<LetGo | null> {
  return new Promise((answer) => {
    locks.request(NAME, options, (lock) => {
      if (!lock) return answer(null);
      return new Promise<void>((letGo) => answer(letGo));
    }).catch(() => answer(null)); // given up, or the browser refused
  });
}

/** The lock, or null when another tab has it. */
export async function tryLock(): Promise<LetGo | null> {
  const locks = webLocks();
  return locks ? take(locks, { ifAvailable: true }) : () => {};
}

/** The lock, once the tab that has it lets go; null when `signal` gave up first. */
export async function waitForLock(signal: AbortSignal): Promise<LetGo | null> {
  const locks = webLocks();
  return locks ? take(locks, { signal }) : null;
}
