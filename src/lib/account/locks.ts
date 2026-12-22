// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * One lock for each account, across this browser's tabs (v0.27.0): a move, its
 * Close, and what a sign-in finishes of an earlier move never run side by side.
 * Where the browser has no Web Locks they run without one (R-CFD-5).
 */
import { PREFIX } from './keys';

export function withAccountLock<T>(uid: string, step: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? (locks.request(`${PREFIX}${uid}`, step) as Promise<T>) : step();
}
