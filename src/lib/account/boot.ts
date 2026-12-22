// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The first thing a load does in this browser (v0.27.0): once, it notes what the
 * release before left, and only on a LATER load deletes that release's keys.
 * It never throws, and never touches a project.
 */
import {
  LS_ACTIVE_PROJECT, LS_HAS_UPLOADED, LS_INVITE_CLOUD_PENDING, LS_STORAGE_MODE, LS_TOS_ACCEPTED_VERSION,
  LS_TOS_WRITE_PENDING, TOS_VERSION,
} from '@/lib/constants';
import { KEYS, listedIds, readKey, removeKey, writeKey } from './keys';

/** The open-project pointer names an account's project: no browser project has that id. */
export function pointsAtAccount(): boolean {
  const id = readKey(LS_ACTIVE_PROJECT);
  return id !== null && !listedIds().includes(id);
}

function oldMode(): string {
  const mode = readKey(LS_STORAGE_MODE);
  if (mode === 'cloud') return 'cloud';
  return readKey(LS_TOS_ACCEPTED_VERSION) !== null && (mode === null || mode === 'local') ? 'local-signed-in' : 'signed-out';
}

/** Each record only where there is none. `boot` comes last: refused any of them, the boot runs again at the next load. */
function takeNotes(): void {
  const writePending = readKey(LS_TOS_WRITE_PENDING) === 'true';
  const accepted = readKey(LS_TOS_ACCEPTED_VERSION);
  const notes: Array<[string, string]> = [[KEYS.oldMode, oldMode()]];
  // A stored mode of `cloud` is no sign of a live session: every browser that ever used Cloud carries it.
  if (accepted !== null || writePending) notes.push([KEYS.hint, '1']);
  if (writePending && accepted === TOS_VERSION) notes.push([KEYS.tosPending, '*']);
  if (notes.every(([key, value]) => readKey(key) !== null || writeKey(key, value))) writeKey(KEYS.boot, '1');
}

function deleteRetired(): void {
  const wasCloud = readKey(LS_STORAGE_MODE) === 'cloud' || readKey(KEYS.oldMode) === 'cloud';
  if (wasCloud && pointsAtAccount()) removeKey(LS_ACTIVE_PROJECT);
  for (const key of [LS_STORAGE_MODE, LS_HAS_UPLOADED, LS_INVITE_CLOUD_PENDING, LS_TOS_WRITE_PENDING]) removeKey(key);
}

export function boot(): void {
  if (typeof window === 'undefined') return;
  if (readKey(KEYS.boot) === '1') deleteRetired();
  else takeNotes();
}

boot();
