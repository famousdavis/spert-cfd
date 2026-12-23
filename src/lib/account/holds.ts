// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Holds (v0.27.0): what a close or an ending kept of work the account does not
 * have. The cloud driver writes them, whole, from page memory; they are offered
 * to the same account later, and move as a NEW project, never re-sent.
 *
 * One key per page session and project. A tab id would not do: it survives a
 * reload, and the reloaded page would write over its predecessor's hold.
 */
import type { Project } from '@/types';
import { fingerprint, workOf } from '@/lib/kept-copies';

export interface Hold {
  sourceId: string;
  name: string;
  /** The project's owner is someone else. */
  shared: boolean;
  at: string;
  fp: string;
  project: Project;
  /** Every change in it was handed over by an attempt that may have landed. */
  mayHaveLanded: boolean;
}

const PREFIX = 'spertcfd-acct:unsent:';

export const holdKey = (uid: string, driverId: string, projectId: string): string =>
  `${PREFIX}${uid}:${driverId}.${projectId}`;

const inKeyOrder = (_key: string, value: unknown): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    : value;

/** Everything a hold can carry, as one short text: name, workflow, days AND settings. */
export function contentFingerprint(p: Pick<Project, 'name' | 'workflow' | 'snapshots' | 'settings'>): string {
  return fingerprint(JSON.stringify([workOf(p), p.settings], inKeyOrder));
}

/**
 * Write a hold and read it back. Returns what `dropHold` needs, or null when
 * storage refused it: then the work is lost at a close, and nothing can be shown.
 */
export function writeHold(key: string, hold: Hold): string | null {
  try {
    localStorage.setItem(key, JSON.stringify(hold));
    return heldAt(key) === hold.at ? hold.at : null;
  } catch {
    return null;
  }
}

function heldAt(key: string): string | undefined {
  return (JSON.parse(localStorage.getItem(key) ?? 'null') as Hold | null)?.at;
}

/** Remove a hold, only if it is still the one written at `at`. One that cannot be read stays. */
export function dropHold(key: string, at: string): void {
  try {
    if (heldAt(key) === at) localStorage.removeItem(key);
  } catch {
    // stays
  }
}

/** This account's holds, oldest first. One that cannot be read is not listed, and not touched. */
export function listHolds(uid: string): Array<{ key: string; hold: Hold }> {
  const found: Array<{ key: string; hold: Hold }> = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(`${PREFIX}${uid}:`)) continue;
    const hold = readHold(key);
    if (hold) found.push({ key, hold });
  }
  return found.sort((a, b) => (a.hold.at < b.hold.at ? -1 : 1));
}

function readHold(key: string): Hold | null {
  try {
    const hold = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Hold> | null;
    return hold && typeof hold.sourceId === 'string' && hold.project ? (hold as Hold) : null;
  } catch {
    return null;
  }
}

/** Whether the account's own copy, as the server confirmed it, holds all of the held content: its write landed. */
export function isLanded(hold: Hold, row: Project | undefined): boolean {
  return !!row && row.id === hold.sourceId && contentFingerprint(row) === hold.fp;
}
