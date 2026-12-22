// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What this browser can offer the account signed in (v0.27.0): its own projects,
 * and the holds kept for this account alone.
 */
import type { Project } from '@/types';
import { readLocalPrefs } from '@/lib/local-prefs';
import { projectPrefOf } from '@/lib/project-prefs';
import { parseProjectText, readProjectText } from '@/lib/storage';
import { browserFingerprint } from './fingerprint';
import { contentFingerprint, holdKey, isLanded, listHolds, type Hold } from './holds';
import { listedIds } from './keys';
import { standingOf } from './recognise';
import { readDismissed, recordsFor } from './records';

export interface Candidate {
  /** A browser project's id, or a hold's `{driverId}.{projectId}`. */
  id: string;
  kind: 'browser' | 'held';
  name: string;
  /** Held: of a project someone else owns. */
  shared: boolean;
  createdAt: string;
  /** Held: when it was held. The project's own is the account's, not the unsent change's. */
  updatedAt?: string;
  /** The account may already have it: listed, not counted. */
  may: boolean;
  /** "Don't show again for these" was chosen for it. */
  dismissed: boolean;
}

export const isCounted = (c: Candidate): boolean => !c.may && !c.dismissed;

/** An item of this browser, as it is now, with the fingerprint of what a move sends of it. */
export interface Item { project: Project; fp: string }

/** Read without writing (`loadProject` rewrites an older text). Null: gone, unlisted, or it cannot be read. */
export function readBrowserItem(id: string): Item | null {
  if (!listedIds().includes(id)) return null;
  const project = parseProjectText(readProjectText(id) ?? '');
  return project && { project, fp: browserFingerprint(project, projectPrefOf(readLocalPrefs(), id)) };
}

const heldPrefix = (uid: string): string => holdKey(uid, '', '').slice(0, -1);
export const heldKeyOf = (uid: string, id: string): string => heldPrefix(uid) + id;
export interface Held { id: string; key: string; hold: Hold }
export const holdsFor = (uid: string): Held[] =>
  listHolds(uid).map(({ key, hold }) => ({ id: key.slice(heldPrefix(uid).length), key, hold }));

export const readHeldItem = (uid: string, id: string): Item | null => {
  const found = holdsFor(uid).find((held) => held.id === id);
  return found ? { project: found.hold.project, fp: contentFingerprint(found.hold.project) } : null;
};

/** Why an item is no candidate for this account, or null. `fpNow`: its fingerprint as it is now. */
export function excludedBecause(uid: string, id: string, fpNow?: string): string | null {
  for (const { uid: owner, record } of recordsFor(id)) {
    if (!record || record.state === 'pending') return 'a move of it is not finished';
    if (owner !== uid) continue;
    if (record.state === 'moved') return 'moved into this account';
    if (fpNow === undefined || record.fp === fpNow) return 'a kept copy, unchanged';
  }
  return null;
}

/** This account's own kept copy, edited since: new work, whatever the account has. (Only asked when nothing excludes it.) */
const isEditedCopy = (uid: string, id: string): boolean => recordsFor(id).some((r) => r.uid === uid);

/** Everything to offer. `rows`: the account's projects, as the server last answered. */
export function listCandidates(uid: string, rows: readonly Project[]): Candidate[] {
  const dismissed = readDismissed(uid);
  const found: Candidate[] = [];
  const add = (id: string, { name, createdAt }: Project, more: Pick<Candidate, 'kind' | 'may' | 'shared' | 'updatedAt'>) => {
    found.push({ id, name, createdAt, ...more, dismissed: dismissed.includes(id) });
  };
  for (const id of listedIds()) {
    const item = readBrowserItem(id);
    if (!item || excludedBecause(uid, id, item.fp)) continue;
    const standing = isEditedCopy(uid, id) ? 'new' : standingOf(item.project, uid, rows);
    if (standing !== 'known') add(id, item.project, { kind: 'browser', may: standing === 'may', shared: false, updatedAt: item.project.updatedAt });
  }
  for (const { id, hold } of holdsFor(uid)) {
    if (excludedBecause(uid, id) || hasLanded(hold, rows)) continue;
    add(id, hold.project, { kind: 'held', may: hold.mayHaveLanded, shared: hold.shared, updatedAt: hold.at });
  }
  return found;
}

/** The account's own project holds all of it: nothing of it is unsent any more. */
export const hasLanded = (hold: Hold, rows: readonly Project[]): boolean =>
  isLanded(hold, rows.find((row) => row.id === hold.sourceId));
