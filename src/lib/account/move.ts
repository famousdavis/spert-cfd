// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Moving a project of this browser, or a hold, into the account signed in
 * (v0.27.0): as a NEW project, once, whatever stops half way. Its record is
 * written first and says which id the account's copy has; the copy here goes
 * only after the account has shown its own, and only if it is still what was sent.
 *
 * Callers hold the account's lock. Every wait ends with the session.
 */
import { nanoid } from 'nanoid';
import { arrayUnion, doc, getDocFromServer, setDoc, type Firestore } from 'firebase/firestore';
import type { ChangeLogEntry, Project } from '@/types';
import { PROJECTS_COL, SETTINGS_COL, newProjectData } from '@/lib/firestore-helpers';
import { writeUploadedPref } from '@/lib/firestore-prefs';
import { readLocalPrefs, writeLocalPref } from '@/lib/local-prefs';
import { overCap, projectPrefOf, sanitizeProjectPrefs } from '@/lib/project-prefs';
import { REASON_FAILED, REASON_UNREACHABLE } from '@/lib/spert-account';
import { deleteProject } from '@/lib/storage';
import {
  excludedBecause, hasLanded, heldKeyOf, holdsFor, readBrowserItem, readHeldItem, type Candidate, type Item,
} from './candidates';
import { currentDb } from './instance';
import { removeKey } from './keys';
import { ENDED, NO_ANSWER, codeOf, within, type Life } from './life';
import { holdClosing, ifNotClosing } from './locks';
import { countMoved, readRecord, recordsOf, removeRecord, writeRecord, type UploadRecord } from './records';

/** One move, or one Close, for one person. */
export interface Mover { uid: string; life: Life }

const WAIT_MS = 30_000;
/** At Close, and in what a sign-in finishes. */
const SHORT_WAIT_MS = 10_000;

const UNREACHED = new Set(['unavailable', 'cancelled', 'unauthenticated', 'deadline-exceeded', NO_ANSWER, ENDED]);
const isUnreached = (code: string): boolean => UNREACHED.has(code) || code.startsWith('auth/');
export const reasonFor = (code: string): string => (isUnreached(code) ? REASON_UNREACHABLE : REASON_FAILED);

const database = (): Firestore => {
  const db = currentDb();
  if (!db) throw new Error('no Firebase');
  return db;
};

/**
 * Whether the account has the project this browser minted `accountId` for.
 * The rules refuse a project that is not there, so a refusal means no. Any
 * other failure throws.
 */
async function accountHas({ life }: Mover, accountId: string, ms: number): Promise<boolean> {
  try {
    return (await within(life, getDocFromServer(doc(database(), PROJECTS_COL, accountId)), ms)).exists();
  } catch (err) {
    if (codeOf(err) === 'permission-denied') return false;
    throw err;
  }
}

async function create({ uid, life }: Mover, accountId: string, project: Project): Promise<void> {
  const now = new Date().toISOString();
  const entry = (action: ChangeLogEntry['action']): ChangeLogEntry => ({ action, timestamp: now, actor: uid });
  // Its own log goes whole, other people's entries included; `uploaded` is what recognises it later.
  const log = [...(project._changeLog ?? []), entry('uploaded'), entry('created')];
  await within(life, setDoc(doc(database(), PROJECTS_COL, accountId), newProjectData(uid, project, now, log)), WAIT_MS);
}

/** Its colour and archive, and its place in the order. True: the account had no room for the colour and archive. */
async function complete({ uid, life }: Mover, id: string, accountId: string, held: boolean): Promise<boolean> {
  const settings = doc(database(), SETTINGS_COL, uid);
  const pref = held ? {} : projectPrefOf(readLocalPrefs(), id);
  let noRoom = false;
  if (pref.color || pref.archived) {
    const stored = await within(life, getDocFromServer(settings), WAIT_MS);
    noRoom = overCap(sanitizeProjectPrefs(stored.data()?.projectPrefs), accountId, true);
    if (!noRoom) await within(life, writeUploadedPref(database(), uid, accountId, pref), WAIT_MS);
  }
  await within(life, setDoc(settings, { projectOrder: arrayUnion(accountId) }, { merge: true }), WAIT_MS);
  return noRoom;
}

/**
 * The item gets into the account, complete. Throws what stopped it, the record then left as it is. True: the account
 * had no room for its colour and archive.
 */
async function land(m: Mover, id: string, record: UploadRecord, item: Item | null, held: boolean): Promise<boolean> {
  if (!(await accountHas(m, record.accountId, WAIT_MS))) {
    // Only what the person chose: edited since, it is a candidate again.
    if (!item || item.fp !== record.fp) {
      removeRecord(m.uid, id);
      throw Object.assign(new Error('changed since'), { code: 'spert/changed' });
    }
    try {
      await create(m, record.accountId, item.project);
    } catch (err) {
      if (isUnreached(codeOf(err))) throw err;
      if (!(await accountHas(m, record.accountId, WAIT_MS))) {
        removeRecord(m.uid, id); // refused, and not there: offered again
        throw err;
      }
    }
  }
  return complete(m, id, record.accountId, held);
}

const readItem = (uid: string, id: string, held: boolean): Item | null => (held ? readHeldItem(uid, id) : readBrowserItem(id));

export interface Moved {
  id: string;
  held: boolean;
  record: UploadRecord;
  /** Its result is closed: other tabs may finish what is left of it. */
  release(): void;
}
export type MoveOutcome =
  | { kind: 'moved'; moved: Moved; noRoom: boolean }
  | { kind: 'failed'; reason: string }
  /** Gone, or another tab has moved it, since it was listed. */
  | { kind: 'skipped' };

/** One ticked item. */
export async function moveOne(m: Mover, c: Pick<Candidate, 'id' | 'kind' | 'name'>): Promise<MoveOutcome> {
  const held = c.kind === 'held';
  const item = readItem(m.uid, c.id, held);
  if (!item || excludedBecause(m.uid, c.id, item.fp)) return { kind: 'skipped' };
  const record: UploadRecord = {
    accountId: nanoid(8), at: new Date().toISOString(), fp: item.fp, state: 'pending', name: item.project.name,
  };
  if (!writeRecord(m.uid, c.id, record)) return { kind: 'failed', reason: REASON_FAILED };
  try {
    const noRoom = await land(m, c.id, record, item, held);
    // ⚠️ Before the record says `moved`: a sign-in in another tab finishes a moved item whose lock is free.
    const release = await within(m.life, holdClosing(m.uid, c.id, m.life), WAIT_MS);
    writeRecord(m.uid, c.id, { ...record, state: 'moved' });
    return { kind: 'moved', moved: { id: c.id, held, record, release }, noRoom };
  } catch (err) {
    console.error('A project was not moved:', codeOf(err));
    return { kind: 'failed', reason: reasonFor(codeOf(err)) };
  }
}

/** Remove what is in this browser of a project the account has. ⚠️ No wait between the test and the removal. */
function clearHere(uid: string, id: string, held: boolean, fp: string): void {
  if (readItem(uid, id, held)?.fp === fp) {
    if (held) removeKey(heldKeyOf(uid, id));
    else {
      deleteProject(id);
      writeLocalPref(id, 'color', undefined);
      writeLocalPref(id, 'archived', undefined);
      countMoved();
    }
  } // else edited since: it stays, and is offered again
  removeRecord(uid, id);
}

/** Close, for one item that stays only in the account. With no answer both stay, for the next sign-in. */
export async function finishOne(m: Mover, { id, held, record }: Omit<Moved, 'release'>): Promise<void> {
  try {
    const there = await accountHas(m, record.accountId, SHORT_WAIT_MS);
    if (readRecord(m.uid, id)?.accountId !== record.accountId) return; // another tab finished it
    if (there) clearHere(m.uid, id, held, record.fp);
    else removeRecord(m.uid, id);
  } catch (err) {
    console.error('A moved project was not checked, so its copy stays here:', codeOf(err));
  }
}

/** Close with "Keep a copy". False: this browser had no room to mark it; the copy stays all the same. */
export function keepOne(uid: string, { id, record }: Moved): boolean {
  if (readRecord(uid, id)?.accountId !== record.accountId) return true;
  if (writeRecord(uid, id, { ...record, state: 'kept' })) return true;
  removeRecord(uid, id);
  return false;
}

/** One record of an earlier visit. Any answer but a clear one leaves it for the next sign-in. */
async function finishRecord(m: Mover, id: string, record: UploadRecord, held: boolean): Promise<void> {
  const item = readItem(m.uid, id, held);
  if (record.state === 'kept') {
    if (!item) removeRecord(m.uid, id);
    return;
  }
  try {
    if (record.state === 'moved') {
      await ifNotClosing(m.uid, id, async () => {
        // Its result can have been closed since the record was read, and the copy kept.
        if (readRecord(m.uid, id)?.state === 'moved') await finishOne(m, { id, held, record });
      });
      return;
    }
    await land(m, id, record, item, held);
    writeRecord(m.uid, id, { ...record, state: 'moved' });
    await finishOne(m, { id, held, record });
  } catch (err) {
    console.error('An unfinished move was not completed:', codeOf(err));
  }
}

/**
 * At a sign-in: finish what an earlier move left, and drop the holds the
 * account turns out to have. `rows` as the server last answered. True: the
 * account may have a project it did not have.
 */
export async function finishEarlier(m: Mover, rows: readonly Project[]): Promise<boolean> {
  const heldIds = new Set(holdsFor(m.uid).map((held) => held.id));
  const records = recordsOf(m.uid);
  for (const { id, record } of records) {
    // One that cannot be read is left alone.
    if (record && m.life.live()) await finishRecord(m, id, record, heldIds.has(id));
  }
  if (m.life.live()) {
    for (const { id, key, hold } of holdsFor(m.uid)) {
      if (!excludedBecause(m.uid, id) && hasLanded(hold, rows)) removeKey(key);
    }
  }
  return records.some(({ record }) => record?.state === 'pending');
}
