// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { nanoid } from 'nanoid';
import type { Project, StorageIndex } from '@/types';
import type { ProjectListItem, StorageDriver } from './storage-driver';
import { createLocalStorageDriver } from './local-storage-driver';
import { buildClone, cloneName } from './clone-project';
import { isAsKept, recordKept, sameWork } from './kept-copies';
import { copyLocalPrefs, readLocalPrefs } from './local-prefs';
import { loadIndex, parseProjectText, readProjectText, removeProjectData, saveIndex } from './storage';
import { isRefusedPrefId, projectPrefOf, type ProjectPref } from './project-prefs';

/**
 * "Keep local copy" at a switch from Cloud to local (`StorageSection` and the
 * Cloud Storage window; one body since v0.21.0). Every listed project is
 * copied into this browser under its cloud id: the full list, archived ones
 * included (DASH26 O61). A project that cannot be read or saved is skipped
 * and logged, as before.
 *
 * v0.26.1: a copy already in this browser that someone worked on is never
 * written over. It is first saved as a project of its own, "X (copy)", and only
 * then replaced by the account's version (`keepOne`). Until v0.26.0 the second
 * Keep Local Copy wrote over the first, with everything done on it.
 *
 * v0.21.0 (DASH26 R36): the person's tile colours and archive for the
 * projects copied come too, into this browser's map, before the switch; the
 * ids are the same, so the copy is exact: each copied id's local entry
 * becomes its cloud entry, an empty one included, which clears whatever an
 * earlier copy left there (PR #115 review, Opus-PR115-1 -02). Entries for
 * ids not copied are kept. Nothing is copied when the cloud map was never
 * read (O54): an unread map is not an empty one.
 */
export async function keepLocalCopy(projects: ProjectListItem[], cloudDriver: StorageDriver): Promise<{ copied: string[] }> {
  const localDriver = createLocalStorageDriver();
  const copied: string[] = [];
  for (const p of projects) {
    try {
      const full = await cloudDriver.loadProject(p.id);
      // Everything from here reads and writes this browser only: the account's
      // version is in hand before this browser's is looked at, so a day another
      // tab recorded during that read is seen, not overwritten.
      if (full && (await keepOne(full, [...projects.map((q) => q.name), full.name], localDriver))) {
        copied.push(full.id);
      }
    } catch (err) {
      console.error('Failed to copy project to local storage:', (err as { code?: string }).code ?? 'unknown');
    }
  }
  copyPrefsOf(copied, cloudDriver);
  return { copied };
}

/**
 * One project. False when this browser's version cannot be read: it is left
 * byte for byte and not replaced. Rejects when a write is refused (storage
 * full), with this browser as it was.
 *
 * "Already here" is a stored value under that id, listed or not: a tab that
 * still has a project open after another tab deleted it goes on saving to it.
 */
async function keepOne(full: Project, accountNames: string[], localDriver: StorageDriver): Promise<boolean> {
  const text = readProjectText(full.id);
  let worked: Project | null = null;
  if (text !== null && !isAsKept(full.id, text)) {
    const mine = parseProjectText(text);
    if (!mine) {
      console.error('Keep local copy: the version in this browser cannot be read; left as it is');
      return false;
    }
    if (!sameWork(mine, full)) worked = mine;
  }

  const index = loadIndex();
  const copyId = nanoid(8);
  try {
    // List an unlisted value first, so the "(copy)" lands right after it, and
    // the driver never takes its data for a half-made create to clean up.
    if (text !== null && !index.projectIds.includes(full.id)) {
      saveIndex({ ...index, projectIds: [...index.projectIds, full.id] });
    }
    if (worked) await saveBeside(worked, full.id, copyId, accountNames, localDriver);
    await localDriver.createProject(full);
  } catch (err) {
    if (text !== null) putBack(index, copyId);
    throw err;
  }
  recordKept(full);
  return true;
}

/** This browser's version as a project of its own, right after the original, with its tile colour and archive. */
async function saveBeside(mine: Project, id: string, copyId: string, accountNames: string[], localDriver: StorageDriver): Promise<void> {
  const name = cloneName(mine.name, [...browserNames(), ...accountNames]);
  await localDriver.createProject(
    buildClone(mine, { id: copyId, name, now: new Date().toISOString() }),
    { after: id, shownIds: [] },
  );
  const pref = projectPrefOf(readLocalPrefs(), id);
  if (!pref.color && !pref.archived) return;
  const result = copyLocalPrefs([[copyId, pref]]);
  // The work is saved; its colour and archive are not worth refusing it for.
  if ('refused' in result) console.error('Keep local copy: the copy has no colour or archive:', result.refused);
}

/** The names of the projects this browser lists, read without writing. */
function browserNames(): string[] {
  return loadIndex().projectIds.flatMap((id) => {
    const text = readProjectText(id);
    const project = text === null ? null : parseProjectText(text);
    return project ? [project.name] : [];
  });
}

/**
 * Undo a project whose account version was refused, so this browser is as it
 * was. Without it the "(copy)" stayed beside an unchanged original, and every
 * further Keep Local Copy added another until the storage was full.
 */
function putBack(index: StorageIndex, copyId: string): void {
  removeProjectData(copyId);
  const prefs = projectPrefOf(readLocalPrefs(), copyId);
  if (prefs.color || prefs.archived) copyLocalPrefs([[copyId, {}]]);
  try {
    saveIndex(index);
  } catch (err) {
    console.error('Keep local copy: project list not put back:', (err as { name?: string }).name ?? 'unknown');
  }
}

/** The person's cloud colours and archive for `ids`, into this browser's map (R36). */
function copyPrefsOf(ids: string[], cloudDriver: StorageDriver): void {
  const read = cloudDriver.getProjectPrefs();
  if (read.status !== 'ready') return;
  const entries: Array<[string, ProjectPref]> = ids
    .filter((id) => !isRefusedPrefId(id))
    .map((id): [string, ProjectPref] => [id, projectPrefOf(read.prefs, id)]);
  if (entries.length === 0) return;
  const result = copyLocalPrefs(entries);
  if ('refused' in result) console.error('Keep local copy: colours and archive not copied:', result.refused);
}
