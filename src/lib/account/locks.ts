// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * One lock for each account, across this browser's tabs (v0.27.0): a move, its
 * Close, and what a sign-in finishes of an earlier move never run side by side.
 *
 * And one for each moved item, from before its record says `moved` until its
 * result is closed: another tab must not remove a copy while the person is
 * choosing to keep it. A page that goes lets both go.
 *
 * Where the browser has no Web Locks everything runs without one (R-CFD-5).
 */
import { PREFIX } from './keys';
import type { Life } from './life';

const webLocks = (): LockManager | undefined => (typeof navigator === 'undefined' ? undefined : navigator.locks);

export function withAccountLock<T>(uid: string, step: () => Promise<T>): Promise<T> {
  const locks = webLocks();
  return locks ? (locks.request(`${PREFIX}${uid}`, step) as Promise<T>) : step();
}

const closingName = (uid: string, id: string): string => `${PREFIX}closing:${uid}:${id}`;

/** Take one item's lock. Returns how to let it go; the session's end lets it go too. */
export async function holdClosing(uid: string, id: string, life: Life): Promise<() => void> {
  const locks = webLocks();
  if (!locks) return () => {};
  let release = () => {};
  const until = new Promise<void>((resolve) => { release = resolve; });
  void life.ended.then(release);
  await new Promise<void>((granted) => {
    locks.request(closingName(uid, id), () => {
      granted();
      return until;
    }).catch(() => granted());
  });
  return release;
}

/** Run `step`, unless a page has the item's result open. */
export async function ifNotClosing(uid: string, id: string, step: () => Promise<void>): Promise<void> {
  const locks = webLocks();
  if (!locks) return step();
  await locks.request(closingName(uid, id), { ifAvailable: true }, async (lock) => { if (lock) await step(); });
}
