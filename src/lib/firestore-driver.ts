// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { nanoid } from 'nanoid';
import {
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  deleteDoc,
  deleteField,
  arrayUnion,
  arrayRemove,
  collection,
  query,
  where,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  runTransaction,
  type Transaction,
  type Firestore,
  type DocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import type { Project, ChangeLogEntry, PendingInvite, InvitationStatus } from '@/types';
import type {
  StorageDriver,
  ProjectListItem,
  ProjectMemberRole,
  AssignableRole,
  ProjectPlacement,
  ProjectMove,
  MoveOutcome,
  SaveLost,
  EndedSession,
  UnsentWork,
} from './storage-driver';
import {
  PROJECTS_COL,
  SETTINGS_COL,
  newProjectData,
  appendChangeLogEntry,
} from './firestore-helpers';
import { validateProjectData } from './storage';
import { runCloudTransaction } from './cloud-transaction';
import { DEBOUNCE_CLOUD_MS } from './constants';
import { DATA_VERSION } from './migrations';
import { callRevokeInvite, callResendInvite } from './callables';
import { normalizeUpdatedAt } from './updated-at';
import { placeAfter } from './project-order';
import { moveAmongShown, withStoredSlots } from './order-move';
import { writeProjectPrefs } from './firestore-prefs';
import {
  isRefusedPrefId,
  overCap,
  projectPrefOf,
  sanitizeProjectPrefs,
  withPrefField,
  type PrefValue,
  type PrefsRead,
  type ProjectPrefField,
  type ProjectPrefs,
} from './project-prefs';
import { cloudProjectData, cloudText, type CloudSetAsideReport } from './cloud-load-guards';
import { noteCloudSetAside } from './cloud-load-notices';
import { LeaveRefusedError } from './leave-project';
import {
  applyChanges,
  committed,
  dropChangedBack,
  givenUp,
  handedOver,
  noteChanges,
  noteFile,
  noteName,
  notLanded,
  same,
  stillLost,
  type Applied,
  type Carried,
  type Changes,
  type Raw,
} from './changes';
import { contentFingerprint, dropHold, holdKey, writeHold } from './account/holds';

// ── Invitation helpers ──────────────────────────────────

const INVITATIONS_COL = 'spertsuite_invitations';

/**
 * Coerce a Firestore Timestamp (or number, or undefined) into millis.
 * Server-written `createdAt`/`expiresAt` fields land as Timestamp
 * objects; the SDK exposes `.toMillis()` for conversion.
 */
function tsToMillis(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    const fn = (value as { toMillis: () => number }).toMillis;
    if (typeof fn === 'function') return fn.call(value);
  }
  return 0;
}

/**
 * Map a raw spertsuite_invitations Firestore document into the
 * strongly-typed PendingInvite domain object. Defaults match the
 * suite-shared schema — missing string fields fall back to '' or
 * sensible enum values, missing timestamps to 0, missing send count
 * to 0. Caller is responsible for filtering by status === 'pending'.
 */
function mapToPendingInvite(
  id: string,
  d: Record<string, unknown>,
  fallbackProjectId: string,
  callerUid: string,
): PendingInvite {
  return {
    tokenId: id,
    appId: (d['appId'] as string) ?? 'spertcfd',
    modelId: (d['modelId'] as string) ?? fallbackProjectId,
    modelName: (d['modelName'] as string) ?? '',
    inviteeEmail: (d['inviteeEmail'] as string) ?? '',
    role: (d['role'] as PendingInvite['role']) ?? 'editor',
    isVoting: Boolean(d['isVoting']),
    inviterUid: (d['inviterUid'] as string) ?? callerUid,
    inviterName: (d['inviterName'] as string) ?? '',
    inviterEmail: (d['inviterEmail'] as string) ?? '',
    status: (d['status'] as InvitationStatus) ?? 'pending',
    createdAt: tsToMillis(d['createdAt']),
    expiresAt: tsToMillis(d['expiresAt']),
    lastEmailSentAt: tsToMillis(d['lastEmailSentAt']),
    emailSendCount:
      typeof d['emailSendCount'] === 'number'
        ? (d['emailSendCount'] as number)
        : 0,
    updatedAt: tsToMillis(d['updatedAt']),
    ...(d['acceptedAt'] !== undefined ? { acceptedAt: tsToMillis(d['acceptedAt']) } : {}),
    ...(d['acceptedByUid'] !== undefined
      ? { acceptedByUid: d['acceptedByUid'] as string }
      : {}),
  };
}

// ── Internal helpers ────────────────────────────────────

/**
 * `updatedAt` through `normalizeUpdatedAt`, with SPERT® Forecaster's warning
 * (`firestore-converters.ts` at df59b2d) when the stored value carries no
 * recoverable instant. LEAVE AND LOG, never stamp: substituting the current
 * date or `createdAt` would manufacture data with the wrong meaning.
 *
 * v0.18.0 (DASH26 R1a): until then this file deliberately did not log,
 * because the Projects tab's tile rendered the case ("Updated —") and the
 * user already saw it. The tile no longer shows `updatedAt` (DASH26 R7: it
 * shows the latest snapshot's date), so nothing renders the case any more and,
 * by that comment's own reasoning, it is logged here as Forecaster logs it.
 * The message names neither the project nor the value, as this app's other
 * load warnings do (`cloud-load-notices.ts`).
 */
function readUpdatedAt(value: unknown): string | undefined {
  const updatedAt = normalizeUpdatedAt(value);
  if (updatedAt === undefined) {
    console.warn('[SPERT CFD] cloud-load: a project\'s updatedAt carries no recoverable instant; left unset, not stamped');
  }
  return updatedAt;
}

/**
 * A Project from a Firestore document's data.
 * Strips cloud-only fields so consumers see the same shape as local mode.
 *
 * v0.16.4: another editor of a shared project can write this document, so
 * name, workflow, snapshots and settings are read through the checks in
 * `cloud-load-guards.ts`, and each metadata field keeps only its own type.
 * A value set aside is passed to `report`; the rest of the project loads.
 */
function mapDataToProject(id: string, data: Record<string, unknown>, report: CloudSetAsideReport = noteCloudSetAside): Project {
  return {
    id,
    ...cloudProjectData(id, data, report),
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    updatedAt: readUpdatedAt(data.updatedAt),
    _version: typeof data._version === 'string' ? data._version : DATA_VERSION,
    // Preserve fingerprinting fields if present
    ...(typeof data._originRef === 'string' && { _originRef: data._originRef }),
    ...(Array.isArray(data._changeLog) && { _changeLog: data._changeLog }),
    // Preserve cloud metadata for internal use
    ...(typeof data.owner === 'string' && { owner: data.owner }),
    ...(typeof data.members === 'object' && data.members !== null && !Array.isArray(data.members) && { members: data.members as Project['members'] }),
    ...(data.schemaVersion !== undefined && { schemaVersion: data.schemaVersion as string }),
  };
}

const MEMBER_ROLES: readonly ProjectMemberRole[] = ['owner', 'editor', 'viewer'];

/**
 * One project-list entry. v0.16.4: a name that is not text reads as '' and
 * is reported, so one project cannot take the list down for everyone it
 * names; an owner that is not text reads as none.
 *
 * v0.18.0 (DASH26 R1a): also this user's role and the member count, from the
 * same document, so the Projects tab gates Delete, Edit and Share and shows
 * its badges from the list itself, before and without the per-project stats
 * load. A role that is not one of the three reads as none, which the tile
 * treats as "no gate".
 */
function toListItem(id: string, data: Record<string, unknown>, uid: string): ProjectListItem {
  const members = data.members;
  const memberMap =
    typeof members === 'object' && members !== null && !Array.isArray(members)
      ? (members as Record<string, unknown>)
      : undefined;
  const role = memberMap?.[uid];
  return {
    id,
    name: cloudText(data.name, id, 'project-name', noteCloudSetAside),
    owner: typeof data.owner === 'string' ? data.owner : undefined,
    role: MEMBER_ROLES.includes(role as ProjectMemberRole) ? (role as ProjectMemberRole) : undefined,
    memberCount: memberMap ? Object.keys(memberMap).length : undefined,
  };
}

// ── The merged save: failures and state ─────────────────

/** Another save got there first: this attempt is certainly not on the account. */
const CONTENTION = new Set(['aborted', 'failed-precondition']);
/** Refused for good: given up at once. The list is of what may be GIVEN UP; every other failure is tried again. */
const REFUSED = new Set([
  'permission-denied', 'not-found', 'invalid-argument', 'out-of-range', 'unimplemented', 'data-loss',
]);
/** The account was not reached, or its answer was lost: tried again without a cap, as is every `auth/…` code. */
const UNREACHED = new Set(['unavailable', 'cancelled', 'unauthenticated']);
/** Any other code is given up after this many in a row. */
const CAP_OTHER = 5;

type FailureKind = 'contention' | 'unreached' | 'other';

function failureKind(code: string): FailureKind {
  if (CONTENTION.has(code)) return 'contention';
  // Offline, a sign-in token that cannot be renewed fails with an `auth/…` code.
  return UNREACHED.has(code) || code.startsWith('auth/') ? 'unreached' : 'other';
}

/** The wait before the attempt after `tries` failures of one kind in a row. */
function retryDelay(kind: FailureKind, tries: number): number {
  return kind === 'contention' ? Math.min(2_000, 50 * tries) : Math.min(30_000, 2_000 * 2 ** (tries - 1));
}

const codeOf = (err: unknown): string => (err as { code?: string }).code ?? 'unknown';

/** The caller of a save, answered when what it gave is on the account, was judged, or is given up. */
interface Waiter {
  resolve: () => void;
  reject: (err: unknown) => void;
}

/** One transaction. */
interface Attempt {
  /** The changes it carries: until it hands them over, those at its start. */
  carried: Carried;
  /** Set once it has handed its writes over: its commit may land. */
  done?: Applied;
  waiters: Waiter[];
}

/** What the driver keeps of one project. ⚠️ Each field has a falsifier that fails without it: a new field needs one. */
interface SaveQueue {
  /** What the person changed and the account does not have. */
  changes: Changes;
  /** The account's document as last heard of or read. For the screen and the holds only: no write reads it. */
  doc?: Raw;
  /** `updatedAt` of `doc`, when this page read or wrote it itself and the listener has not brought it yet. */
  ahead?: unknown;
  /** A delivery that was not `ahead`: older or newer, so the account is to be read. The newest one. */
  odd?: Raw;
  /** What the page shows: `doc` with the changes on it. */
  shown?: Project;
  attempt: Attempt | null;
  /** Callers of saves no attempt has carried. */
  waiters: Waiter[];
  /** The pause after an edit, or the wait before a retry. */
  timer?: ReturnType<typeof setTimeout>;
  /** Failures in a row of one `kind`, since the last commit. */
  tries: number;
  kind?: FailureKind;
  /** An attempt went unanswered since the last commit: a collaborator's value then stays, and the change is named. */
  late: boolean;
  /** A Leave or a Delete is out: nothing is sent. */
  leaving: boolean;
  /** The hold this driver wrote for it. */
  hold?: { key: string; at: string };
}

const ignoreSetAside: CloudSetAsideReport = () => {};

/** A project as a hold keeps it: without the fields that tie it to its account and members. */
function stripCloudFields(project: Project): Project {
  const { owner: _owner, members: _members, schemaVersion: _schemaVersion, _originRef, _storageRef, ...rest } = project;
  return rest;
}

// ── Factory ─────────────────────────────────────────────

/**
 * Creates a FirestoreDriver for the given authenticated user.
 * All project operations are scoped to projects where the user is a member.
 */
export function createFirestoreDriver(uid: string, db: Firestore): StorageDriver {
  // Creates whose project setDoc has not settled: projectId → that setDoc.
  //
  // Until a create lands, the server holds no document, and the rule
  // `allow get: if isCfdMember(resource.data)` DENIES any get or listen on it
  // (resource is null). The app reads a new project at once — it becomes the
  // active project, its card loads stats — so without this every such read
  // failed, and the denied listener was taken for a revoked share
  // (QC26 Q01: 10/10 on the emulator against the deployed rules).
  //
  // While a create is in flight, loadProject gives the project as this page
  // has it, with every edit made since, and onProjectChange and the saves wait
  // for the create to land.
  const inFlightCreates = new Map<string, Promise<void>>();

  // ── The merged save (v0.27.0) ─────────────────────────
  //
  // Per project, the queue holds what the person CHANGED (`lib/changes.ts`),
  // never a project object. An attempt is one transaction: read the account's
  // document, apply the changes to it, write the fields they touch. The page
  // shows `shown`: the last document this driver heard of or read, with the
  // unsent changes on it. Until v0.27.0 a save wrote the page's whole copy, so a
  // collaborator's day was lost under it, and a delivery replaced unsent work.
  const queues = new Map<string, SaveQueue>();
  const listeners = new Map<string, Set<(p: Project | null) => void>>();
  const lostListeners = new Set<(e: SaveLost) => void>();
  /** One writer of holds: one session of one page. */
  const driverId = nanoid(8);
  /** An ending stopped this driver: nothing is sent, and no answer counts. */
  let stopped = false;

  function queueOf(id: string): SaveQueue {
    let x = queues.get(id);
    if (!x) {
      x = { changes: new Map(), attempt: null, waiters: [], tries: 0, late: false, leaving: false };
      queues.set(id, x);
    }
    return x;
  }

  /** Whether any of the project's work is not on the account yet. */
  const unsent = (id: string): boolean => !!queues.get(id)?.changes.size || inFlightCreates.has(id);

  /** Whether there is something to ask of the account: work to write, or a delivery to judge. */
  const asks = (x: SaveQueue): boolean => x.changes.size > 0 || x.odd !== undefined;

  /** The account's document as last heard of, as the app reads it. */
  const accountOf = (id: string, x: SaveQueue): Project | undefined =>
    x.doc && mapDataToProject(id, x.doc, ignoreSetAside);

  // Unsent work that is not a project's: colour, archive, order, a Delete, a
  // Leave. It cannot be held, so an ending that does not wait for it loses it.
  let othersOut = 0;
  const flushed = new Set<() => void>();
  const othersUnsent = (): boolean => othersOut > 0 || pendingPrefs.size > 0 || prefsInFlight.size > 0;
  const anythingUnsent = (): boolean => othersUnsent() || [...queues.keys()].some(unsent);

  /** Something was answered: a `flush` that waits for the last of it ends here. */
  function answered(): void {
    if (!stopped && anythingUnsent()) return;
    for (const done of flushed) done();
    flushed.clear();
  }

  /** Count an order write, a Delete or a Leave as unsent until it settles. Returns `out` itself. */
  function countOut<T>(out: Promise<T>): Promise<T> {
    othersOut++;
    const back = () => {
      othersOut--;
      answered();
    };
    out.then(back, back);
    return out;
  }

  /** Work out the screen again. `latest`: the object the person just gave, which has any day or state they added. */
  function show(id: string, x: SaveQueue, latest?: Project): void {
    if (!x.doc) return;
    x.shown = mapDataToProject(id, applyChanges(id, x.doc, x.changes, { shown: [x.shown, latest] }).raw, ignoreSetAside);
  }

  function emit(id: string, x: SaveQueue): void {
    if (!x.shown) return;
    for (const callback of listeners.get(id) ?? []) callback(x.shown);
  }

  function showAgain(id: string, x: SaveQueue, latest?: Project): void {
    show(id, x, latest);
    emit(id, x);
  }

  /**
   * The listener (or the list) has brought a version of the document. While the
   * listener is behind what this page read or wrote itself, any other version may
   * be older or newer: it is not shown, and the account is asked, so the screen
   * never steps back.
   */
  function hear(id: string, raw: Raw): SaveQueue {
    const x = queueOf(id);
    if (x.ahead !== undefined && raw.updatedAt !== x.ahead) {
      x.odd = raw;
      if (!x.timer) send(id);
      return x;
    }
    x.ahead = undefined;
    x.odd = undefined;
    x.doc = raw;
    show(id, x);
    return x;
  }

  /** This page read or wrote a version itself: nothing it was brought before is newer. */
  function took(x: SaveQueue, raw: Raw): void {
    const brought = x.ahead === undefined ? x.doc?.updatedAt : x.odd?.updatedAt;
    x.doc = raw;
    x.ahead = raw.updatedAt === brought ? undefined : raw.updatedAt;
    x.odd = undefined;
  }

  function stopTimer(x: SaveQueue): void {
    clearTimeout(x.timer);
    x.timer = undefined;
  }

  function resolveAll(waiters: Waiter[]): void {
    for (const w of waiters.splice(0)) w.resolve();
  }

  /** When nothing is unsent, the callers are answered, and a hold of this page's that says otherwise goes. */
  function rest(x: SaveQueue): void {
    if (x.changes.size || x.attempt) return;
    if (x.odd === undefined) {
      x.late = false;
      stopTimer(x);
      x.tries = 0;
    }
    resolveAll(x.waiters);
    dropOwnHold(x);
    answered();
  }

  /** Drop everything unsent (a Delete or a Leave made, an ending). */
  function dropAll(id: string): void {
    const x = queues.get(id);
    if (!x) return;
    x.changes.clear();
    stopTimer(x);
    resolveAll(x.waiters);
  }

  /** The person gave something: show it, and send it after `wait` (a retry already waiting keeps its time). */
  function given(id: string, x: SaveQueue, w: Waiter, wait: number, latest?: Project): void {
    x.waiters.push(w);
    showAgain(id, x, latest);
    if (!x.changes.size) {
      rest(x);
      return;
    }
    if (x.attempt || (x.timer && x.tries)) return;
    clearTimeout(x.timer);
    x.timer = setTimeout(() => send(id), wait);
  }

  function tellLost(id: string, what: string[], code: string): void {
    for (const listener of lostListeners) listener({ id, what, code });
  }

  /** Start an attempt, unless one is out or there is nothing to ask. */
  function send(id: string): void {
    const x = queueOf(id);
    stopTimer(x);
    if (stopped || x.attempt || x.leaving || !asks(x)) return;
    const creating = inFlightCreates.get(id);
    if (creating) {
      // Until it lands there is nothing to read.
      creating.then(() => send(id), () => send(id));
      return;
    }
    const a: Attempt = { carried: new Map(x.changes), waiters: x.waiters.splice(0) };
    x.attempt = a;
    // ⚠️ ONE attempt a transaction: the retries are this queue's. With the SDK's
    // own, an attempt that fails on a sign-in token that cannot be renewed
    // (offline for an hour) fails an assertion inside the SDK and is never
    // answered, and nothing of the project is sent again.
    runTransaction(db, (tx) => attempt(tx, id, x, a), { maxAttempts: 1 }).then(
      (written) => {
        if (!stopped) landed(id, x, a, written);
      },
      (err: unknown) => {
        if (!stopped) failed(id, x, a, codeOf(err));
      },
    );
  }

  /** Inside the transaction: the changes given by now, on the account's document as it is. Returns it as it will be. */
  async function attempt(tx: Transaction, id: string, x: SaveQueue, a: Attempt): Promise<Raw> {
    const ref = doc(db, PROJECTS_COL, id);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw Object.assign(new Error('absent'), { code: 'not-found' });
    const account = snap.data();
    const done = applyChanges(id, account, x.changes, { late: x.late, shown: [x.shown] });
    a.carried = new Map(x.changes);
    a.waiters.push(...x.waiters.splice(0));
    if (!x.changes.size) return account; // a read only, or all of it changed back meanwhile
    const written: Raw = { updatedAt: new Date().toISOString(), _version: DATA_VERSION };
    for (const f of done.fields) written[f] = done.raw[f];
    tx.set(ref, written, { mergeFields: Object.keys(written) });
    a.done = done;
    const now = { ...account, ...written };
    handedOver(a.carried, done, mapDataToProject(id, now, ignoreSetAside));
    return now;
  }

  function landed(id: string, x: SaveQueue, a: Attempt, written: Raw): void {
    x.attempt = null;
    // A name is told only if it is still true now.
    const lost = a.done?.lost.length ? stillLost(id, written, x.changes, a.done.lost) : [];
    if (a.done) committed(x.changes, a.carried, lost, mapDataToProject(id, written, ignoreSetAside));
    x.late = false;
    x.tries = 0;
    took(x, written);
    showAgain(id, x);
    resolveAll(a.waiters);
    if (lost.length) tellLost(id, lost.map((l) => l.label), 'both-changed');
    if (x.changes.size) send(id);
    else rest(x);
  }

  function failed(id: string, x: SaveQueue, a: Attempt, code: string): void {
    x.attempt = null;
    const kind = failureKind(code);
    x.tries = x.kind === kind ? x.tries + 1 : 1;
    x.kind = kind;
    const refused = REFUSED.has(code);
    if (a.done && (kind === 'contention' || refused)) notLanded(a.carried, a.done);
    // While a Leave or a Delete is out, its answer decides: made, the changes go with it; refused, they are sent.
    if (!x.leaving && (refused || (kind === 'other' && x.tries >= CAP_OTHER))) giveUp(id, x, a, code);
    else tryAgain(id, x, a, kind);
  }

  /** The attempt failed and its work stays: show it, and send it again after a wait. */
  function tryAgain(id: string, x: SaveQueue, a: Attempt, kind: FailureKind): void {
    // Contention does not itself make the next attempt late; one already late stays late until a commit.
    if (kind === 'contention') dropChangedBack(x.changes);
    else x.late = true; // an attempt that only read the account too: it was not reached
    x.waiters.unshift(...a.waiters);
    showAgain(id, x);
    if (!x.changes.size) rest(x);
    if (x.leaving || !asks(x)) return;
    x.timer = setTimeout(() => send(id), retryDelay(kind, x.tries));
  }

  /** The save cannot land: what it carried goes, by name. What was given since stays, and is sent. */
  function giveUp(id: string, x: SaveQueue, a: Attempt, code: string): void {
    // It carried nothing: the read that was to judge a delivery is refused (to
    // someone who may not write, perhaps). The delivery is shown.
    if (!a.carried.size && x.odd) {
      x.doc = x.odd;
      x.ahead = undefined;
      x.odd = undefined;
    }
    // Not lost if all of it was given again since: that is still to be sent.
    const lost = [...a.carried].some(([k, c]) => x.changes.get(k) === c);
    givenUp(id, x.changes, a.carried, x.doc);
    x.tries = 0;
    showAgain(id, x);
    for (const w of a.waiters) w.reject(Object.assign(new Error(`save lost: ${code}`), { code }));
    if (lost) {
      x.hold = undefined; // a hold already written stays on offer
      tellLost(id, ['the save'], code);
    }
    if (!x.changes.size) rest(x);
    send(id);
  }

  /** A Leave or a Delete: nothing is sent while it is out. Made, what was unsent goes with it; refused, it is sent. */
  async function holdingBack<T>(id: string, act: () => Promise<T>): Promise<T> {
    const x = queueOf(id);
    x.leaving = true;
    let result: T;
    try {
      result = await act();
    } catch (err) {
      x.leaving = false;
      send(id);
      throw err;
    }
    dropAll(id);
    x.leaving = false;
    return result;
  }

  /** Send now what waits: a flush, or the browser back online. */
  function sendWaiting(): void {
    for (const [id, x] of queues) if (x.timer) send(id);
  }
  if (typeof window !== 'undefined') window.addEventListener('online', sendWaiting);

  // ── Holds: at a close and at an ending, unsent work is kept in this browser, whole, and offered later as a copy ──

  /** Every change is one an attempt handed over, so the account may have all of it. */
  function mayHaveLanded(id: string, x: SaveQueue): boolean {
    if (inFlightCreates.has(id)) return x.changes.size === 0;
    return [...x.changes.values()].every((c) => c.sent.some((v) => same(v, c.v)));
  }

  function holdOne(id: string, x: SaveQueue): boolean {
    if (!x.shown) return false;
    const project = stripCloudFields(x.shown);
    const { owner } = x.shown;
    const key = holdKey(uid, driverId, id);
    const at = writeHold(key, {
      sourceId: id,
      name: project.name,
      shared: !!owner && owner !== uid,
      at: new Date().toISOString(),
      fp: contentFingerprint(project),
      project,
      mayHaveLanded: mayHaveLanded(id, x),
    });
    if (at === null) return false;
    x.hold = { key, at };
    return true;
  }

  function holdUnsent(): EndedSession {
    const held: string[] = [];
    const notHeld: string[] = [];
    for (const [id, x] of queues) {
      if (!unsent(id)) dropOwnHold(x); // written at a close before; its change taken back since, with an attempt still out
      else if (holdOne(id, x)) held.push(id);
      else notHeld.push(id);
    }
    return { held, notHeld };
  }

  function dropOwnHold(x: SaveQueue): void {
    if (!x.hold) return;
    dropHold(x.hold.key, x.hold.at);
    x.hold = undefined;
  }

  /** Build the membership query for this user's projects. */
  function membershipQuery() {
    // ⚠️ This filter's SHAPE is a security boundary, not a convenience.
    // firestore.rules constrains `list` on this collection to
    // members[request.auth.uid] in ['owner', 'editor', 'viewer'], and Firestore
    // permits a list query ONLY when its filter PROVES that constraint. Drop or
    // change this filter and you do not get more rows — you get
    // PERMISSION_DENIED, and no project loads at all.
    // Until 2026-08-19 the rule was `allow list: if isAuth()`, which let any
    // signed-in SPERT user read every project in this collection.
    // ⚠️ The rule and this query are pinned together by
    // rules-tests/project-collections-list.test.ts in the spert-landing-page
    // repo (`npm run test:rules`). That test encodes this query AS WRITTEN and
    // lives in a DIFFERENT repository, so it will NOT fail when you edit this
    // line. Change one, change the other.
    return query(
      collection(db, PROJECTS_COL),
      where(`members.${uid}`, 'in', ['owner', 'editor', 'viewer']),
    );
  }

  /**
   * The last order this driver read or wrote (v0.20.2, DASH26 R2o, O53a):
   * what a move builds on when the stored order cannot be read now (offline),
   * so an offline drop is still written, queued, and sent on reconnect, as
   * before. Null until a read answers: a driver that never read an order
   * writes none. Kept here, not taken from the SDK's cache: offline, a read of
   * a settings document that did not exist rejects instead of answering "no
   * document" (measured, DASH26 R2 pre-flight R05), so a new person's offline
   * drop would write nothing. A read that found no document gives `[]`.
   */
  let lastOrder: string[] | null = null;
  /**
   * Bumped by every whole-order write this driver issues. A read takes its
   * order as `lastOrder` only if no such write was issued while it was in
   * flight: a list snapshot's read that began before a drop and answered
   * after it would otherwise bring back the order the drop replaced.
   */
  let orderWrites = 0;

  /** The order a settings snapshot holds: its string ids, or `[]` with no document or no list. */
  function orderOf(snap: DocumentSnapshot): string[] {
    const order: unknown = snap.exists() ? snap.data().projectOrder : undefined;
    return Array.isArray(order) ? order.filter((x): x is string => typeof x === 'string') : [];
  }

  /** Record what a read issued at write count `seen` answered (see `orderWrites`). */
  function noteRead(order: string[], seen: number): void {
    if (seen === orderWrites) lastOrder = order;
  }

  // ── Tile colour and archive (v0.21.0, DASH26 R2) ─────
  //
  // The person's map, read ONCE with the order (O62): the first settings read
  // that reaches the server makes it `ready` (a missing document is `{}`),
  // and from then on it is the session's truth; list snapshots and reloads
  // re-read the order only, so a change still waiting to be written is never
  // replaced by an older server value (another device's change shows after a
  // reload). A read that fails, or answers from the cache (offline), leaves
  // `failed` (O54: a failed read is not "no settings"), and each later read
  // retries until one succeeds: every list snapshot and reload, and
  // `retryProjectPrefs` (the window's `online` event, the Projects tab
  // mounting; DASH26 §7 answer 1). Measured: a list listener does not fire on
  // reconnect when the list has not changed (pre-flight R09).
  let prefsRead: PrefsRead = { status: 'loading' };
  const prefsListeners = new Set<(read: PrefsRead) => void>();
  // Changes not yet written, one per (id, field), under a timer of their own
  // (never a project save's); the values are read when it fires.
  const pendingPrefs = new Map<string, { id: string; field: ProjectPrefField }>();
  let prefsTimer: ReturnType<typeof setTimeout> | undefined;
  let prefsRetry: Promise<unknown> | null = null;
  // Writes sent and not yet answered, each its changes (a put-back keeps them).
  const prefsInFlight = new Set<ReadonlyArray<{ id: string; field: ProjectPrefField }>>();
  const refusedListeners = new Set<() => void>();
  // A refusal no listener heard (the Projects tab was not open): told to the next one.
  let refusalUnheard = false;

  function setPrefsRead(next: PrefsRead): void {
    prefsRead = next;
    for (const listener of prefsListeners) listener(next);
  }

  /**
   * A colour or archive write the server refused (PR #115 review,
   * Opus-PR115-2 -09). The map had shown the change since it was made, so it
   * is put back from a fresh read of the person's settings, keeping the
   * changes still waiting or on their way (each field takes the value the map
   * holds for it now); a read that fails too leaves the map `failed`, as any
   * failed read (O54: the line, the controls off, the retries), and drops
   * what waits, which can no longer be written against a known map. Then the
   * person is told, in the words a refused local write uses.
   */
  async function putPrefsBack(): Promise<void> {
    let fresh: ProjectPrefs | null = null;
    try {
      const snap = await getDocFromServer(doc(db, SETTINGS_COL, uid));
      fresh = sanitizeProjectPrefs(snap.exists() ? snap.data().projectPrefs : undefined);
    } catch {
      fresh = null;
    }
    if (fresh === null) {
      clearTimeout(prefsTimer);
      prefsTimer = undefined;
      pendingPrefs.clear();
      setPrefsRead({ status: 'failed' });
    } else {
      const held = prefsRead.status === 'ready' ? prefsRead.prefs : fresh;
      let next = fresh;
      for (const { id, field } of [...pendingPrefs.values(), ...[...prefsInFlight].flat()]) {
        next = withPrefField(next, id, field, projectPrefOf(held, id)[field] as PrefValue<typeof field>);
      }
      setPrefsRead({ status: 'ready', prefs: next });
    }
    answered();
    if (refusedListeners.size === 0) refusalUnheard = true;
    for (const listener of refusedListeners) listener();
  }

  /** What a settings read means for the map: only the first good one counts. */
  function notePrefsRead(snap: DocumentSnapshot | null): void {
    if (prefsRead.status === 'ready') return;
    if (!snap || snap.metadata?.fromCache) {
      if (prefsRead.status !== 'failed') setPrefsRead({ status: 'failed' });
      return;
    }
    setPrefsRead({ status: 'ready', prefs: sanitizeProjectPrefs(snap.exists() ? snap.data().projectPrefs : undefined) });
  }

  /** Send the changes waiting, with the values the map holds now. */
  function writePendingPrefs(): void {
    clearTimeout(prefsTimer);
    prefsTimer = undefined;
    if (pendingPrefs.size === 0 || prefsRead.status !== 'ready') return;
    const changes = [...pendingPrefs.values()];
    pendingPrefs.clear();
    prefsInFlight.add(changes);
    writeProjectPrefs(db, uid, changes, prefsRead.prefs).then(
      () => {
        prefsInFlight.delete(changes);
        answered();
      },
      (err) => {
        prefsInFlight.delete(changes);
        console.error('setProjectPref: write failed:', (err as { code?: string }).code ?? 'unknown');
        return putPrefsBack();
      },
    );
  }

  /** Read the user's project order from settings. */
  async function loadProjectOrder(): Promise<string[]> {
    const seen = orderWrites;
    try {
      const snap = await getDoc(doc(db, SETTINGS_COL, uid));
      // Any read that answers, a cached one included (it holds the last
      // server read and this client's own pending writes), is an order read.
      noteRead(orderOf(snap), seen);
      notePrefsRead(snap);
      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data.projectOrder)) {
          return data.projectOrder as string[];
        }
      }
    } catch {
      // A failed read: no order to sort by (unordered ids sort last), and
      // the map, if not yet read, is `failed`, never "no settings".
      notePrefsRead(null);
    }
    return [];
  }

  /**
   * The stored order, read strictly for a placement (v0.19.0, DASH26 O22 c):
   * null when the read failed or did not reach the server, so the caller skips
   * the placement and never writes an order built on nothing. Unlike
   * loadProjectOrder, which reads a failure as "no order yet" (`[]`) — written
   * whole, that would replace the person's order with one or two ids.
   * A read issued while this client's own order write is pending sees it
   * (measured, DASH26 R1b M2 and D4).
   */
  async function readStoredOrder(): Promise<string[] | null> {
    const seen = orderWrites;
    try {
      const snap = await getDoc(doc(db, SETTINGS_COL, uid));
      if (snap.metadata.fromCache) return null;
      const order = orderOf(snap);
      noteRead(order, seen);
      return order;
    } catch {
      return null;
    }
  }

  // Whole-order writes take turns: positioned creates since v0.19.0 (DASH26
  // R1b F1), and drag-and-drop moves with them since v0.20.2 (DASH26 R2o,
  // O53a). Each reads the order only once the one before it has ISSUED its
  // order write, so the read sees it (a read issued while this client's own
  // write is pending answers with it: measured, DASH26 R2 pre-flight R12).
  // Without this, two clones started together both read the same order and
  // the second write dropped the first copy to the end (measured 3/3,
  // pre-flight D5). A turn ends when the writes are issued, not acked, so an
  // offline write never holds up the next one.
  let orderTurn: Promise<void> = Promise.resolve();

  /** Take the next turn; resolves with the function that ends it. */
  async function takeOrderTurn(): Promise<() => void> {
    const previous = orderTurn;
    let endTurn = () => {};
    orderTurn = new Promise<void>((resolve) => { endTurn = resolve; });
    await previous;
    return endTurn;
  }

  /**
   * Issue a whole-order write and make it this driver's last order. Returns
   * the write itself, settled when the server acknowledges it: offline it is
   * queued, and settles on reconnect.
   */
  function writeWholeOrder(order: string[]): Promise<void> {
    orderWrites++;
    lastOrder = order;
    return countOut(setDoc(doc(db, SETTINGS_COL, uid), { projectOrder: order }, { merge: true }));
  }

  function logOrderWriteFailure(what: string, err: unknown): void {
    console.error(`${what} failed:`, (err as { code?: string }).code ?? 'unknown');
  }

  /**
   * The project write of a positioned create: after a strict read of the
   * order, the project write and the whole-order write go out in ONE
   * synchronous run (O22 d), so the moment the create resolves, a fresh client
   * reads the copy after its source (measured, pre-flight D1; M3). A failed
   * read skips the order write; the create's arrayUnion append then stands
   * (O22 c). Resolves or rejects with the project write.
   */
  async function placedProjectWrite(
    id: string,
    docData: Record<string, unknown>,
    placement: ProjectPlacement,
  ): Promise<void> {
    const endTurn = await takeOrderTurn();
    let written: Promise<void>;
    try {
      const stored = await readStoredOrder();
      written = setDoc(doc(db, PROJECTS_COL, id), docData);
      if (stored) {
        writeWholeOrder(placeAfter(stored, placement.shownIds, placement.after, id)).catch((err) => {
          logOrderWriteFailure('createProject: placement', err);
        });
      }
    } finally {
      endTurn();
    }
    await written;
  }

  /**
   * Whether a project document no longer exists on the server. A member's read
   * of a document that does not exist is refused (the `get` rule reads
   * `resource.data.members`), so a refusal means gone (or no longer theirs); a
   * read that cannot reach the server answers false.
   */
  async function isGone(ref: ReturnType<typeof doc>): Promise<boolean> {
    try {
      // Not `getDocFromServer`: with a listener open on the document, that answers with the listener's view.
      return !(await runCloudTransaction(db, (tx) => tx.get(ref))).exists();
    } catch (err) {
      return codeOf(err) === 'permission-denied';
    }
  }

  /** Listen to one project doc; a permission-denied error reads as revoked access. */
  function listenToProject(id: string): () => void {
    // Capture unsubscribe synchronously (onSnapshot returns it before any
    // async error callback can fire).
    let unsubscribe: (() => void) | null = null;
    unsubscribe = onSnapshot(
      doc(db, PROJECTS_COL, id),
      (snap) => {
        // Echo prevention: skip snapshots from our own pending writes
        if (snap.metadata.hasPendingWrites) return;
        if (!snap.exists()) return;
        cloudProjectData(id, snap.data(), noteCloudSetAside);
        // The account's version goes UNDER the person's unsent changes, never over them.
        emit(id, hear(id, snap.data()));
      },
      (err) => {
        const code = (err as { code?: string }).code;
        console.error('onProjectChange listener error:', code ?? err);
        if (code === 'permission-denied') {
          // No access: nothing it brought is shown any more, nor the project again when
          // an unsent change is refused after this, until the page asks for it anew.
          queueOf(id).odd = undefined;
          listeners.delete(id);
          // Access to this project was revoked. Unsubscribe the failing
          // listener and notify the UI to remove it from view.
          // onProjectListChange self-recovers (revoked doc falls out of
          // the membership query automatically).
          unsubscribe?.();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('spert:project-access-revoked', {
                detail: { id },
              }),
            );
          }
        }
      },
    );
    return () => unsubscribe?.();
  }

  /** Sort projects by saved order, with unordered projects at the end. */
  function sortByOrder(
    projects: ProjectListItem[],
    order: string[],
  ): ProjectListItem[] {
    const orderMap = new Map(order.map((id, idx) => [id, idx]));
    return [...projects].sort((a, b) => {
      const aIdx = orderMap.get(a.id) ?? Infinity;
      const bIdx = orderMap.get(b.id) ?? Infinity;
      return aIdx - bIdx;
    });
  }

  /**
   * A list entry, under this page's own unsent rename. The list reads whole
   * documents: one goes into the save queue (for the screen, and for a hold)
   * only when no listener is open on it, whose own view may be newer.
   */
  function listItem(id: string, data: Raw): ProjectListItem {
    const x = listeners.get(id)?.size ? queueOf(id) : hear(id, data);
    return toListItem(id, x.changes.size && x.shown ? { ...data, name: x.shown.name } : data, uid);
  }

  /** The last list the server answered. */
  let lastList: QuerySnapshot | null = null;

  /** The entries of a list read or delivery, in the person's order. */
  async function listOf(snap: QuerySnapshot): Promise<ProjectListItem[]> {
    const projects: ProjectListItem[] = [];
    lastList = snap;
    // The owner comes with the document, so list consumers (and the
    // spert:models-changed listeners) need no read per project to know whether
    // it is theirs (Lessons 38, 49).
    snap.forEach((d) => projects.push(listItem(d.id, d.data())));
    return sortByOrder(projects, await loadProjectOrder());
  }

  /**
   * Append to project order.
   *
   * arrayUnion, not read-then-write: the server applies it to whatever
   * the document holds when the write lands, so two concurrent creates
   * both land instead of one overwriting the other. The old code read
   * the array, appended locally and wrote the whole thing back, and a
   * second create reading the same array dropped one id.
   *
   * arrayUnion appends only values not already present, so it SUBSUMES
   * the `!order.includes()` guard the read used to feed. Do not keep
   * both.
   *
   * setDoc + merge, NOT updateDoc: updateDoc fails on a missing
   * document, and the settings doc legitimately does not exist for a new
   * user. Measured on the emulator: setDoc + merge + arrayUnion on a
   * non-existent doc yields { projectOrder: ["p1"] }.
   *
   * Caught, not thrown: the project already exists once its own write has
   * landed, so createProject settles on that write alone. A refused
   * append (e.g. a settings field the rules do not yet allow) left the UI
   * calling a saved project unsaved and removing its card; a retry then
   * made a duplicate. Without its entry the project sorts last. Awaited
   * still, so callers that await createProject keep the write order.
   *
   * After a positioned create's order write (v0.19.0), this append finds
   * the id already there and changes nothing; it is the fallback when the
   * placement was skipped.
   */
  async function appendToOrder(id: string): Promise<void> {
    try {
      await setDoc(
        doc(db, SETTINGS_COL, uid),
        { projectOrder: arrayUnion(id) },
        { merge: true },
      );
    } catch (err) {
      console.error(
        'createProject: projectOrder append failed:',
        (err as { code?: string }).code ?? 'unknown',
      );
    }
  }

  async function deleteNow(id: string): Promise<void> {
    const ref = doc(db, PROJECTS_COL, id);
    await holdingBack(id, () => deleteDoc(ref).catch(async (err) => {
      // v0.21.0 (PR #115, CI run 45112517962): a delete whose first commit
      // landed but whose acknowledgement was lost is sent again by the SDK,
      // and the rules then see no document (`isCfdOwner(null)`) and refuse
      // it, though the project is gone (measured on the emulator: refused,
      // and the document no longer there, 1 run in 30; ci-fix/probe5). The
      // list then showed the project again until the server's removal came,
      // and its colour and archive were kept. A refusal is checked against
      // the server: a document still there (or a read that cannot answer)
      // keeps the refusal; one gone means the delete was made.
      if (codeOf(err) !== 'permission-denied' || !(await isGone(ref))) throw err;
    }));

    // Remove from project order. The mirror of createProject's arrayUnion,
    // and measured to match the old `filter(pid => pid !== id)` exactly,
    // including at the doc-absent edge: arrayRemove on a missing document
    // yields [], which is what filtering an empty read gave.
    await setDoc(
      doc(db, SETTINGS_COL, uid),
      { projectOrder: arrayRemove(id) },
      { merge: true },
    );
  }

  async function moveNow(move: ProjectMove): Promise<MoveOutcome> {
    // v0.20.2 (DASH26 R2o, O53a). A WHOLE-ARRAY write, built from the order
    // read now, never from a list the tab holds: until v0.20.2 the tab's
    // list was written as given, so a tab left open undid another device's
    // reorder, and a project this tab had not listed yet lost its place
    // (both measured at 3463be9, DASH26 R2 pre-flight). Every stored id
    // this tab does not show keeps its slot; the move is made among the
    // shown ones. A failed read (offline) falls back to the last order this
    // driver read or wrote, so an offline drop is still queued and sent on
    // reconnect; a driver that never read one writes nothing.
    //
    // Still a race with a plain create's arrayUnion (no turn): an append
    // landing between this read and this write leaves the new id out of
    // the order, so it sorts last until the next move or placement writes
    // it in. It is never removed from the list.
    //
    // The turn ends once the write is issued; the outcome waits for the
    // server's acknowledgement (offline: until reconnect), as the whole-list
    // write before it did, and a refused write is `failed`.
    const endTurn = await takeOrderTurn();
    let next: string[] | null;
    let written: Promise<void>;
    let base: string[] | null;
    let issuedAt: number;
    try {
      base = (await readStoredOrder()) ?? lastOrder;
      if (!base) return { kind: 'unread' };
      next = moveAmongShown(
        withStoredSlots(base, move.heldIds),
        new Set(move.shownIds),
        move.draggedId,
        move.targetId,
      );
      if (!next) return { kind: 'unchanged' };
      written = writeWholeOrder(next);
      issuedAt = orderWrites;
    } finally {
      endTurn();
    }
    try {
      await written;
      return { kind: 'written', order: next };
    } catch (err) {
      logOrderWriteFailure('moveProject: order write', err);
      // Not this driver's order after all, unless another write followed it.
      if (orderWrites === issuedAt) lastOrder = base;
      return { kind: 'failed' };
    }
  }

  /** The create is answered, one way or the other. */
  function createSettled(id: string, written: Promise<void>): void {
    if (inFlightCreates.get(id) === written) inFlightCreates.delete(id);
    rest(queueOf(id));
  }

  /** Drop everything unsent, and stop this driver for good. */
  function stop(): void {
    // The colour and archive changes waiting go too (v0.21.0, O55): one made
    // before a sign-out never reaches the next account.
    clearTimeout(prefsTimer);
    prefsTimer = undefined;
    pendingPrefs.clear();
    // No timer, retry or `online` listener outlives this, and the answer of
    // anything in flight is ignored.
    // Outstanding promises resolve: their callers were awaiting writes that
    // are now moot.
    stopped = true;
    if (typeof window !== 'undefined') window.removeEventListener('online', sendWaiting);
    for (const [id, x] of queues) {
      if (x.attempt) resolveAll(x.attempt.waiters);
      dropAll(id);
    }
    answered();
  }

  // Listeners open now, each its own way to end it: `dispose` ends them all.
  const open = new Set<() => void>();
  let disposed = false;
  let activeId: string | null = null;

  /** `off` once, however often it is called, and no longer listed. */
  function opened(off: () => void): () => void {
    const end = () => {
      if (open.delete(end)) off();
    };
    open.add(end);
    return end;
  }

  return {
    mode: 'cloud',
    workspaceId: uid,

    // ── List operations ───────────────────────────────────

    /**
     * From the server, or not at all (v0.27.0). `getDocs` answers offline from
     * the SDK's cache: an empty list on a cold start, an old one on a warm one,
     * and either would stand for the account's.
     */
    async loadProjectList(): Promise<ProjectListItem[]> {
      return listOf(await getDocsFromServer(membershipQuery()));
    },

    // One with a write of this page still out is no evidence of what the account holds.
    accountRows: () => lastList && lastList.docs
      .filter((d) => !d.metadata.hasPendingWrites)
      .map((d) => mapDataToProject(d.id, d.data(), ignoreSetAside)),

    // ── Project CRUD ──────────────────────────────────────

    async loadProject(id: string): Promise<Project | null> {
      // Unsent work is what the person sees, whatever the account holds.
      const mine = queueOf(id);
      // With a listener open, the read below answers with the listener's view: older than `shown` while `ahead` is set.
      if (mine.shown && (unsent(id) || (mine.ahead !== undefined && listeners.get(id)?.size))) return mine.shown;
      const snap = await getDocFromServer(doc(db, PROJECTS_COL, id));
      if (!snap.exists()) return null;
      cloudProjectData(id, snap.data(), noteCloudSetAside);
      took(mine, snap.data());
      show(id, mine);
      return mine.shown ?? null;
    },

    async createProject(project: Project, placement?: ProjectPlacement): Promise<void> {
      const now = new Date().toISOString();
      const changeLogEntry: ChangeLogEntry = {
        action: 'created',
        timestamp: now,
        actor: uid,
      };

      const docData = newProjectData(uid, project, now, appendChangeLogEntry(project._changeLog, changeLogEntry));

      // Registered in the same synchronous run as createProject() is called,
      // so a read issued straight after it returns already sees the create.
      // v0.19.0 (DASH26 R1b F3): for a positioned create this covers the order
      // read that comes BEFORE the project write too; a read in that window
      // waits for the create instead of asking the server for a document that
      // does not exist yet, which the rules deny.
      const written = placement
        ? placedProjectWrite(project.id, docData, placement)
        : setDoc(doc(db, PROJECTS_COL, project.id), docData);
      inFlightCreates.set(project.id, written);
      hear(project.id, docData); // what the page shows, and a close holds, until it lands
      try {
        await written;
      } catch (err) {
        createSettled(project.id, written);
        throw err;
      }
      // Issued before the create counts as settled, so a flush that waits for
      // the one waits for the other.
      const appended = countOut(appendToOrder(project.id));
      createSettled(project.id, written);
      await appended;
    },

    renameProject(id: string, name: string, from: string): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        const x = queueOf(id);
        noteName(x.changes, from, name, { shown: x.shown, account: accountOf(id, x) });
        given(id, x, { resolve, reject }, 0);
      });
    },

    replaceProject(file: Project): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        const x = queueOf(file.id);
        resolveAll(x.waiters); // the file answers the saves it takes the place of
        noteFile(x.changes, file);
        given(file.id, x, { resolve, reject }, 0);
      });
    },

    saveProject(project: Project, from: Project, how?: { filled?: boolean }): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        const x = queueOf(project.id);
        noteChanges(x.changes, from, project, { shown: x.shown, account: accountOf(project.id, x), filled: how?.filled });
        given(project.id, x, { resolve, reject }, DEBOUNCE_CLOUD_MS, project);
      });
    },

    onSaveLost(callback: (e: SaveLost) => void): () => void {
      lostListeners.add(callback);
      return () => {
        lostListeners.delete(callback);
      };
    },

    isUnsent: (id?: string) => (id === undefined ? anythingUnsent() : unsent(id)),

    unsentWork: (): UnsentWork => ({ projects: [...queues.keys()].filter(unsent), others: othersUnsent() }),

    closeHold: () => holdUnsent().held.length,

    endSession(how: 'keep' | 'anyway'): EndedSession {
      const kept = how === 'keep' ? holdUnsent() : { held: [], notHeld: [] };
      if (how === 'anyway') for (const x of queues.values()) dropOwnHold(x);
      stop();
      return kept;
    },

    dispose(): void {
      disposed = true;
      for (const end of [...open]) end();
    },

    // All of it counts as unsent: the Delete, and its place in the order.
    deleteProject: (id: string): Promise<void> => countOut(deleteNow(id)),

    // ── The open project: this page's memory (v0.27.0) ────
    // The stored pointer is this browser's own, and an account's id never goes in it.

    getActiveProjectId: (): string | null => activeId,

    setActiveProjectId(id: string | null): void {
      activeId = id;
    },

    // It counts as unsent from the drop: it may wait for a turn, and for a read of the order.
    moveProject: (move: ProjectMove): Promise<MoveOutcome> => countOut(moveNow(move)),

    // ── Tile colour and archive (v0.21.0, DASH26 R2) ─────

    getProjectPrefs(): PrefsRead {
      return prefsRead;
    },

    onProjectPrefsChange(callback: (read: PrefsRead) => void): () => void {
      prefsListeners.add(callback);
      return () => {
        prefsListeners.delete(callback);
      };
    },

    setProjectPref(id, field, value) {
      if (isRefusedPrefId(id)) return 'refused-id';
      if (prefsRead.status !== 'ready') return 'unread';
      if (overCap(prefsRead.prefs, id, value)) return 'cap';
      setPrefsRead({ status: 'ready', prefs: withPrefField(prefsRead.prefs, id, field, value) });
      pendingPrefs.set(JSON.stringify([id, field]), { id, field });
      clearTimeout(prefsTimer);
      prefsTimer = setTimeout(writePendingPrefs, DEBOUNCE_CLOUD_MS);
      return null;
    },

    onProjectPrefsRefused(callback: () => void): () => void {
      refusedListeners.add(callback);
      if (refusalUnheard) {
        refusalUnheard = false;
        callback();
      }
      return () => {
        refusedListeners.delete(callback);
      };
    },

    retryProjectPrefs(): void {
      if (prefsRead.status !== 'failed' || prefsRetry) return;
      prefsRetry = loadProjectOrder().finally(() => {
        prefsRetry = null;
      });
    },

    // ── Real-time sync ───────────────────────────────────

    onProjectChange(
      id: string,
      callback: (project: Project | null) => void,
    ): () => void {
      if (disposed) return () => {};
      if (!listeners.has(id)) listeners.set(id, new Set());
      listeners.get(id)!.add(callback);
      // While the create is in flight a listen would be denied — even one
      // opened offline is denied on reconnect (10/10) — and read as a revoked
      // share. Start once the create lands; never, if it fails.
      let off = false;
      let unsubscribe: (() => void) | null = null;
      const creating = inFlightCreates.get(id);
      if (creating) creating.then(() => { if (!off) unsubscribe = listenToProject(id); }, () => {});
      else unsubscribe = listenToProject(id);
      return opened(() => {
        off = true;
        unsubscribe?.();
        listeners.get(id)?.delete(callback);
      });
    },

    onProjectListChange(
      callback: (projects: ProjectListItem[]) => void,
    ): () => void {
      // TODO (v0.12.1 investigation flag): the async snapshot callback
      // awaits loadProjectOrder() mid-flight. Rapid back-to-back
      // snapshots — e.g. burst writes from accept-invite or bulk-share
      // — can interleave such that a later snapshot completes before
      // the earlier one's order resolves, applying stale ordering.
      // Likely fixes: a sequence-token guard that drops late-arriving
      // results, or caching `order` at listener-attach time and
      // invalidating only on an explicit moveProject(). Investigate
      // before the next security audit.
      if (disposed) return () => {};
      let off = false;
      const unsubscribe = onSnapshot(
        membershipQuery(),
        // Metadata changes too, so the step from the cache to the server
        // arrives even when the list did not change (v0.27.0).
        { includeMetadataChanges: true },
        async (snap: QuerySnapshot) => {
          // hasPendingWrites at query level is intentional (Issue 8)
          if (snap.metadata.hasPendingWrites) return;
          // A delivery from the cache never stands for the account's list; only
          // a server answer does.
          if (snap.metadata.fromCache) return;
          const list = await listOf(snap);
          if (!off) callback(list);
        },
        (err) => {
          console.error(
            'onProjectListChange listener error:',
            (err as { code?: string }).code ?? err,
          );
        },
      );
      return opened(() => {
        off = true;
        unsubscribe();
      });
    },

    // ── Export / Import ───────────────────────────────────

    exportProject(project: Project): string {
      // Strip cloud-only fields, inject _storageRef
      const { owner, members, schemaVersion, _originRef, _changeLog, ...data } =
        project;
      return JSON.stringify({ ...data, _storageRef: uid }, null, 2);
    },

    importProject(json: string): Project | null {
      try {
        const data = JSON.parse(json);
        if (!validateProjectData(data)) return null;

        const imported: Project = {
          id: nanoid(8),
          name: data.name,
          createdAt: data.createdAt,
          updatedAt: new Date().toISOString(),
          workflow: data.workflow,
          snapshots: data.snapshots,
          settings: data.settings,
          _version: DATA_VERSION,
        };
        return imported;
      } catch {
        return null;
      }
    },

    // ── Lifecycle ─────────────────────────────────────────

    /** At a close this sends nothing that arrives (measured): `closeHold` keeps the work. */
    flush(): Promise<void> {
      writePendingPrefs();
      sendWaiting();
      if (stopped || !anythingUnsent()) return Promise.resolve();
      return new Promise((resolve) => { flushed.add(resolve); });
    },

    cancelPendingSaves: stop,

    // ── Invitations (suite-wide) ─────────────────────────

    /**
     * Remove a member from a project. Wrapped in a transaction (`runCloudTransaction`) with
     * three semantic guards (Lesson 50, ARCHITECTURE.md):
     *
     *   1. Pre-tx fast-fail — caller cannot remove themselves. Owners
     *      who self-remove orphan the project; non-owners hit guard 3
     *      anyway, but failing fast saves a Firestore round-trip.
     *   2. In-tx — caller must be the project owner. Firestore rules
     *      enforce this server-side, but the client-side guard surfaces
     *      a meaningful error string instead of an opaque
     *      `permission-denied`.
     *   3. In-tx — owner cannot be removed via this API. The owner
     *      field is the source of truth for ownership; removing the
     *      owner row from `members` while leaving `owner` intact would
     *      corrupt schema invariants (Shape B: owner duplicated in
     *      members with role 'owner').
     *
     * The previous implementation used a bare `updateDoc` with
     * `deleteField()`. That call is field-write atomic, but atomicity
     * does not protect the *semantic* invariants above — a non-owner
     * could submit a request that Firestore rules would block at the
     * server, but the UI saw a generic SDK error rather than a
     * domain-meaningful message.
     *
     * Errors are plain `Error` objects so the UI can surface
     * `err.message` directly without routing through
     * `mapInvitationError` (which is reserved for Firebase Functions
     * error mapping).
     */
    async removeCollaborator(projectId: string, userId: string): Promise<void> {
      if (userId === uid) {
        throw new Error('Cannot remove yourself from a project.');
      }
      const ref = doc(db, PROJECTS_COL, projectId);
      await runCloudTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          throw new Error('Project not found.');
        }
        const data = snap.data() as { owner?: string };
        if (data.owner !== uid) {
          throw new Error('Only the project owner can remove members.');
        }
        if (data.owner === userId) {
          throw new Error('Cannot remove the project owner.');
        }
        tx.update(ref, {
          [`members.${userId}`]: deleteField(),
          updatedAt: new Date().toISOString(),
        });
      });
    },

    /**
     * Change a member's role (v0.25.2). Before this the sharing window wrote
     * `{ members: { ...cachedMembers, [userId]: role } }` with `merge: true`,
     * which writes EVERY key of the window's copy: a member removed since it
     * was read (by the owner elsewhere, by `removeCollaborator`, or by the
     * admin tool's account deletion) came back with their old role. The
     * window's live listener narrows that, but an offline change was queued
     * and landed on reconnect, after the removal.
     *
     * A bare `members.${userId}` field-path write is NOT enough on its own: it
     * still brings the target back when the target is the one removed. So the
     * read is fresh, inside the transaction, and the guards mirror
     * `removeCollaborator`'s:
     *
     *   1. the project exists;
     *   2. the caller is still the owner (the rules refuse anyway; this gives
     *      words instead of `permission-denied`);
     *   3. the target is still a key of the fresh `members`;
     *   4. the target is not the owner (the window offers no select for the
     *      owner's row; this keeps `owner` and `members` agreeing).
     *
     * Writes `members.${userId}` and `updatedAt` only, both in the rules'
     * CFD field allowlist. A transaction cannot run offline: it fails at once
     * with the SDK's own message, as removal already does.
     */
    async changeMemberRole(projectId: string, userId: string, role: AssignableRole): Promise<void> {
      const ref = doc(db, PROJECTS_COL, projectId);
      await runCloudTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists()) {
          throw new Error('Project not found.');
        }
        const data = snap.data() as { owner?: string; members?: Record<string, unknown> };
        if (data.owner !== uid) {
          throw new Error('Only the project owner can change roles.');
        }
        const members = data.members;
        if (
          typeof members !== 'object' || members === null
          || !Object.prototype.hasOwnProperty.call(members, userId)
        ) {
          throw new Error('This person is no longer on the project, so their role was not changed.');
        }
        if (data.owner === userId) {
          throw new Error("Cannot change the project owner's role.");
        }
        tx.update(ref, {
          [`members.${userId}`]: role,
          updatedAt: new Date().toISOString(),
        });
      });
    },

    /**
     * Leave a project shared with you (v0.25.7, A-01; Scheduler's
     * `leaveProject` at 6e0f93e, made a transaction by Orch-A01's ruling).
     *
     * The transaction reads the project fresh and refuses, with words, when
     * you are its `owner` FIELD (not the role: someone given the role 'owner'
     * without being the owner can still remove their own key, through the
     * owner's update rule) or no longer a key of `members`. Then it writes
     * EXACTLY `members.<uid>: deleteField()`. No `updatedAt`: the Leave rule
     * (landing c45ff63) requires the write's affected keys to be `members`
     * alone, and `members`' to be this uid alone. A transaction, not a bare
     * `updateDoc`, so offline it fails at once (`unavailable`) instead of
     * waiting for reconnect.
     *
     * Nothing of this project is sent while the Leave is out. Made: what was
     * unsent is dropped; nothing is written for the project after a Leave.
     * Refused: it is sent.
     */
    async leaveProject(projectId: string): Promise<void> {
      const ref = doc(db, PROJECTS_COL, projectId);
      // The Leave's answer can be lost: made, it is then refused at the READ of
      // the next run, for a person who has left may not read the project. That
      // counts as made. Never a refused COMMIT: that one says it was not made.
      let handed = false;
      let made = false;
      const leave = async (tx: Transaction): Promise<void> => {
        const snap = await tx.get(ref).catch((err: unknown) => {
          made = handed && codeOf(err) === 'permission-denied';
          throw err;
        });
        const data = snap.exists() ? (snap.data() as { owner?: unknown; members?: unknown }) : undefined;
        if (data?.owner === uid) throw new LeaveRefusedError('owner');
        const members = data?.members;
        if (
          typeof members !== 'object' || members === null
          || !Object.prototype.hasOwnProperty.call(members, uid)
        ) {
          throw new LeaveRefusedError('not-member');
        }
        tx.update(ref, { [`members.${uid}`]: deleteField() });
        handed = true;
      };
      await countOut(holdingBack(projectId, () => runCloudTransaction(db, leave).catch((err: unknown) => {
        if (!made) throw err;
      })));
    },

    /**
     * List pending invitations for a project. Reads
     * spertsuite_invitations directly via the owner-branch security
     * rule (inviterUid == request.auth.uid). The invitation doc's
     * `modelId` field stores CFD's projectId. Uses the deployed
     * (inviterUid, modelId, createdAt) composite index. Filters
     * status === 'pending' in code (cheaper than a third where).
     */
    async listPendingInvites(projectId: string): Promise<PendingInvite[]> {
      const q = query(
        collection(db, INVITATIONS_COL),
        where('inviterUid', '==', uid),
        where('modelId', '==', projectId),
      );
      const snap = await getDocs(q);
      const out: PendingInvite[] = [];
      snap.forEach((s) => {
        const d = s.data() as Record<string, unknown>;
        if (d['status'] !== 'pending') return;
        out.push(mapToPendingInvite(s.id, d, projectId, uid));
      });
      out.sort((a, b) => b.createdAt - a.createdAt);
      return out;
    },

    /**
     * Soft-revoke a pending invitation via the revokeInvite Cloud
     * Function. Server flips status='revoked' (no delete). Errors
     * propagate as Firebase HttpsError; SharingModal's
     * mapInvitationError translates them to user-facing copy.
     */
    async revokeInvite(tokenId: string): Promise<void> {
      await callRevokeInvite(tokenId);
    },

    /**
     * Re-send a pending invitation via the resendInvite Cloud
     * Function. Server enforces emailSendCount <= 5; HttpsError
     * 'resource-exhausted' is mapped to cap copy by the UI.
     */
    async resendInvite(tokenId: string): Promise<void> {
      await callResendInvite(tokenId);
    },
  };
}
