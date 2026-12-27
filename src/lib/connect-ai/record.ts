// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** Which session this browser runs (v0.28.0), as stored: the page reads it at load, and every tab follows it. */
import { getSession } from '@/lib/account/store';
import { readJson, removeKey, writeKey } from '@/lib/account/keys';

export const AI_PREFIX = 'spertcfd-ai-';
const RECORD_KEY = `${AI_PREFIX}session`;
/** The session's id, while its project is open in the tab that runs it. For the panel in the other tabs. */
export const OPEN_KEY = `${AI_PREFIX}open`;

/** The server's own time at the create, which no browser can choose or change. */
export interface CreatedAt { seconds: number; nanoseconds: number }

export interface AiRecord extends CreatedAt {
  id: string;
  openProductId: string;
  projectId: string;
  /** The project's name when it was connected. */
  name: string;
  place: Place;
}

/** Where the project lives: this browser, or the account of the person with this uid. */
export type Place = 'browser' | `account:${string}`;

/** Null while a session is being restored. */
export function placeNow(): Place | null {
  const { status, user } = getSession();
  if (status === 'signedOut') return 'browser';
  return status === 'signedIn' && user ? `account:${user.uid}` : null;
}

const TEXTS = ['id', 'openProductId', 'projectId', 'name', 'place'] as const;

export function readRecord(): AiRecord | null {
  const r = readJson<AiRecord>(RECORD_KEY);
  return r && TEXTS.every((k) => typeof r[k] === 'string') && Number.isFinite(r.seconds) && Number.isFinite(r.nanoseconds) ? r : null;
}
export const writeRecord = (record: AiRecord): boolean => writeKey(RECORD_KEY, JSON.stringify(record));
export function removeRecord(): void {
  removeKey(RECORD_KEY);
  removeKey(OPEN_KEY);
}

export const sameCreatedAt = (a: CreatedAt | null, b: CreatedAt): boolean =>
  a?.seconds === b.seconds && a.nanoseconds === b.nanoseconds;
/** The browser's session is still this one. */
export function isRecorded(record: AiRecord): boolean {
  const stored = readRecord();
  return stored?.id === record.id && sameCreatedAt(stored, record);
}
