// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What this browser knows of moves into an account (v0.27.0): one record for
 * each account and item, written before the account is, so a move that stops
 * half way is finished at the next sign-in and never made twice.
 */
import { KEYS, UPLOAD_PREFIX, dismissedKey, keysWith, readJson, removeKey, uploadKey, writeKey } from './keys';

export interface UploadRecord {
  /** The project's id in the account, minted for the move. */
  accountId: string;
  at: string;
  /** Of what was sent. */
  fp: string;
  state: 'pending' | 'moved' | 'kept';
  name: string;
}

const STATES: readonly unknown[] = ['pending', 'moved', 'kept'];

/** Null when it cannot be read: it then counts as `pending`, and nothing removes it. */
function parse(key: string): UploadRecord | null {
  const r = readJson<UploadRecord>(key);
  return r && typeof r.accountId === 'string' && typeof r.fp === 'string' && STATES.includes(r.state) ? r : null;
}

/** Every account's records of this item. The key is read from the right: an imported project's id may hold a colon. */
export const recordsFor = (id: string): Array<{ uid: string; record: UploadRecord | null }> =>
  keysWith(UPLOAD_PREFIX)
    .filter((key) => key.endsWith(`:${id}`))
    .map((key) => ({ uid: key.slice(UPLOAD_PREFIX.length, -id.length - 1), record: parse(key) }));

/** "Keep a copy" was chosen for this project, in some account's move. */
export const isKeptCopy = (id: string): boolean => recordsFor(id).some(({ record }) => record?.state === 'kept');

/** This account's records. */
export const recordsOf = (uid: string): Array<{ id: string; record: UploadRecord | null }> =>
  keysWith(uploadKey(uid, '')).map((key) => ({ id: key.slice(uploadKey(uid, '').length), record: parse(key) }));

export const readRecord = (uid: string, id: string): UploadRecord | null => parse(uploadKey(uid, id));
/** False: this browser refused it. */
export const writeRecord = (uid: string, id: string, record: UploadRecord): boolean =>
  writeKey(uploadKey(uid, id), JSON.stringify(record));
export const removeRecord = (uid: string, id: string): void => removeKey(uploadKey(uid, id));

/** The items this account does not want to be asked about again. */
export function readDismissed(uid: string): string[] {
  const ids = readJson<unknown>(dismissedKey(uid));
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}
export function dismiss(uid: string, ids: readonly string[]): void {
  writeKey(dismissedKey(uid), JSON.stringify([...new Set([...readDismissed(uid), ...ids])]));
}

export interface MovedLine { n: number; at: string }
/** Projects of this browser moved away since the last "Got it", or null. */
export function readMovedLine(): MovedLine | null {
  const line = readJson<MovedLine>(KEYS.movedLine);
  return line && typeof line.n === 'number' && line.n > 0 && typeof line.at === 'string' ? line : null;
}
export function countMoved(): void {
  writeKey(KEYS.movedLine, JSON.stringify({ n: (readMovedLine()?.n ?? 0) + 1, at: new Date().toISOString() }));
}
export const forgetMovedLine = (): void => removeKey(KEYS.movedLine);
