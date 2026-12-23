// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Connect AI's session (v0.28.0): the one owner of it, outside React, because it has to act in the middle of a
 * sign-out. See ARCHITECTURE.md, "Connect AI".
 *
 *  - One tab runs it, under one lock (`lock.ts`). The others follow the browser's record of it, and wait for the lock.
 *  - It is one project's, from Connect to its end. Opening another project never moves it.
 *  - What ends it removes the record first; then the server is told, and told again until it answers (`ending.ts`).
 */
import { nanoid } from 'nanoid';
import { codeOf } from '@/lib/account/life';
import { currentDb } from '@/lib/account/instance';
import { subscribeSession } from '@/lib/account/store';
import { callGeneratePairingCode, callTeardownAiSession } from '@/lib/callables';
import { LS_PROJECT_PREFS } from '@/lib/constants';
import { INDEX_KEY } from '@/lib/storage';
import { readKey } from '@/lib/account/keys';
import { endOnServer, failedEndings, keepRetrying, noteEnding, onEndingsChange, retryEndings, stopRetrying } from './ending';
import { hasLocks, tryLock, waitForLock, type LetGo } from './lock';
import { feedFacts, pairedProject, type PageFacts } from './paired-project';
import {
  AI_PREFIX, OPEN_KEY, isRecorded, placeNow, readRecord, removeRecord, sameCreatedAt, writeRecord, type AiRecord, type Place,
} from './record';
import { beginRun, type Run } from './run';
import { createSession, readSession, watchSession } from './server';
import { NO_SESSION, patchAi, type AiState } from './store';

/** How long a start may take. Then it is stopped for good, and the page says that it did not work. */
const START_MS = 10_000;
const CHECK_AGAIN_MS = 15_000;

let active = false;
let run: Run | null = null;
/** This tab has the lock. */
let hold: LetGo | null = null;
/** This tab waits for the lock. */
let waiting: AbortController | null = null;
/** Another tab has it. */
let elsewhere = false;
let checking = false;
let checkAgain: ReturnType<typeof setTimeout> | undefined;
interface Start { id: string; place: Place; stopped: boolean; over: Promise<null>; stop(): void }
let starting: Start | null = null;
const dismissed = new Set<string>();

// ── What the page shows ─────────────────────────────────

function phaseOf(record: AiRecord | null): AiState['phase'] {
  if (run) return 'here';
  if (starting) return 'starting';
  if (!record) return 'none';
  return elsewhere ? 'elsewhere' : 'checking';
}

let pairedShown: AiState['paired'] = null;
/** The same object while it says the same, so that nothing is drawn again for it. */
function pairedOf({ id, projectId, name }: AiRecord): AiState['paired'] {
  if (pairedShown?.sessionId !== id) pairedShown = { sessionId: id, projectId, name };
  return pairedShown;
}

function show(): void {
  const record = readRecord();
  const phase = phaseOf(record);
  const endingFailed = failedEndings().some((id) => !dismissed.has(id));
  if (active) keepRetrying();
  follows(phase === 'elsewhere' ? record : null);
  if (!record || phase === 'none' || phase === 'starting') patchAi({ phase, endingFailed, ...NO_SESSION });
  else patchAi({ phase, endingFailed, paired: pairedOf(record), openThere: readKey(OPEN_KEY) === record.id });
}

/** In a tab that only follows: whether an assistant is connected, for the button's dot. */
let followed: { id: string; stop(): void } | null = null;
function follows(record: AiRecord | null): void {
  if (followed?.id === record?.id) return;
  followed?.stop();
  followed = null;
  if (!record || !currentDb()) return;
  followed = { id: record.id, stop: watchSession(record.id, record, ({ assistant }) => patchAi({ assistant })) };
}

// ── The lock ────────────────────────────────────────────

function letGo(): void {
  hold?.();
  hold = null;
}

function dropRun(): void {
  run?.stop();
  run = null;
  clearTimeout(checkAgain);
}

/** Take the lock for the stored session, now or when the tab that has it lets go. */
async function queue(): Promise<void> {
  const turn = waiting = new AbortController();
  let got = await tryLock();
  if (!got && !turn.signal.aborted) {
    elsewhere = true;
    show();
    got = await waitForLock(turn.signal);
  }
  if (waiting === turn) waiting = null;
  if (!got) return;
  if (turn.signal.aborted || hold) return got();
  hold = got;
  elsewhere = false;
  follow();
}

function stopWaiting(): void {
  waiting?.abort();
  waiting = null;
  elsewhere = false;
}

// ── Following the record ────────────────────────────────

/** Brings this tab in line with the browser's record, the account's session and the project. */
function follow(): void {
  if (!active) return;
  const record = readRecord();
  if (run && !isRecorded(run.record)) {
    dropRun(); // ended in another tab
    letGo();
  }
  if (!record) {
    stopWaiting();
    if (!starting) letGo();
  } else if (run) {
    if (placeNow() === record.place && pairedProject(record) === 'gone') void endAi();
  } else if (!starting) {
    if (hold) void check(record);
    else if (!waiting && !elsewhere) takeUp();
  }
  show();
}

function takeUp(): void {
  if (hasLocks()) void queue();
  else elsewhere = true; // another tab's: this one cannot take it over
}

/** `wait`: the account's state, or its list, is not known yet. */
function verdict(record: AiRecord): 'wait' | 'end' | 'resume' {
  const place = placeNow();
  if (place === null) return 'wait';
  if (place !== record.place) return 'end';
  const project = pairedProject(record);
  if (project === 'unknown') return 'wait';
  return project === 'gone' ? 'end' : 'resume';
}

/** After a reload, or when the tab that ran it went: carry on with the stored session, or end it. */
async function check(record: AiRecord): Promise<void> {
  if (checking) return;
  const before = verdict(record);
  if (before === 'wait') return;
  if (before === 'end') return void endAi();
  checking = true;
  let found: Awaited<ReturnType<typeof readSession>>;
  try {
    found = await readSession(record.id);
  } catch (err) {
    console.error('Connect AI: the stored session was not read:', codeOf(err));
    clearTimeout(checkAgain);
    checkAgain = setTimeout(follow, CHECK_AGAIN_MS);
    return;
  } finally {
    checking = false;
  }
  if (!active || run || !hold || !isRecorded(record)) return follow();
  if (!found || found.expired || !sameCreatedAt(found.createdAt, record)) return void endAi();
  const now = verdict(record); // it may have changed while the server answered
  if (now === 'end') return void endAi();
  if (now === 'resume') begin(record, found.pairing);
}

function begin(record: AiRecord, pairing: string | null): void {
  const over = () => { void endAi(); };
  run = beginRun(record, pairing, { replaced: follow, gone: over, archived: over });
  run.changed();
  show();
}

// ── Starting ────────────────────────────────────────────

export type StartOutcome = 'started' | 'failed' | 'stopped';

function fail(problem: AiState['problem']): StartOutcome {
  patchAi({ problem });
  return 'failed';
}
const noServer = (): AiState['problem'] => (navigator.onLine === false ? 'offline' : 'failed');

function newStart(place: Place): Start {
  let resolve = () => {};
  const over = new Promise<null>((r) => { resolve = () => r(null); });
  const start: Start = {
    id: crypto.randomUUID(), place, stopped: false, over,
    stop() {
      start.stopped = true;
      resolve();
    },
  };
  return start;
}

/** Nothing was shared through it yet, so nobody is warned when this fails: an empty session expires by itself. */
const forget = (id: string): void => { callTeardownAiSession({ sessionId: id }).catch(() => {}); };

/** Stop the start under way, for good: what the server still makes of it is ended when it answers (`create`). */
function stopStart(): void {
  if (!starting) return;
  starting.stop();
  forget(starting.id);
  starting = null;
}

/** The record of the session made; null when the start was stopped before the server had answered. */
async function create(mine: Start, project: { id: string; name: string }): Promise<AiRecord | null> {
  const openProductId = nanoid();
  const made = createSession(mine.id, openProductId);
  // It can still arrive after a stop, also when only reading it back failed.
  const answered = () => { if (mine.stopped) forget(mine.id); };
  made.then(answered, answered);
  const createdAt = await Promise.race([made, mine.over]);
  if (!createdAt || mine.stopped) return null;
  return { id: mine.id, ...createdAt, openProductId, projectId: project.id, name: project.name, place: mine.place };
}

async function connect(mine: Start, project: { id: string; name: string }): Promise<StartOutcome> {
  const got = await tryLock();
  if (mine.stopped) {
    got?.();
    return 'stopped';
  }
  if (!got) return fail('elsewhere');
  hold = got;
  const record = await create(mine, project);
  if (!record) return 'stopped';
  const before = readRecord();
  if (before) void endOnServer(before.id); // only without Web Locks: another tab started one too
  if (!writeRecord(record)) throw new Error('This browser has no room for the record.');
  starting = null;
  patchAi({ problem: null });
  begin(record, null);
  return 'started';
}

/** Connect this project, the open one. The page has asked the person first. */
export async function startAi(project: { id: string; name: string }): Promise<StartOutcome> {
  const place = placeNow();
  patchAi({ problem: null });
  if (navigator.onLine === false) return fail('offline');
  if (starting || run || !place || !currentDb()) return fail('failed');
  const mine = starting = newStart(place);
  show();
  const limit = setTimeout(() => {
    stopStart();
    letGo();
    fail(noServer());
    show();
  }, START_MS);
  try {
    return await connect(mine, project);
  } catch (err) {
    if (mine.stopped) return 'stopped';
    console.error('Connect AI did not start:', codeOf(err));
    forget(mine.id); // it may be there all the same
    return fail(noServer());
  } finally {
    clearTimeout(limit);
    if (!mine.stopped) {
      starting = null;
      if (!run) letGo();
    }
    follow();
  }
}

/** A new pairing code, once the first copy is there to read. ⚠️ For the panel and the prompt only. */
export async function newPairingCode(): Promise<string> {
  const mine = run;
  await mine?.ready;
  if (!mine || run !== mine) throw new Error('No session runs in this tab.');
  return (await callGeneratePairingCode({ sessionId: mine.record.id })).code;
}

// ── Ending ──────────────────────────────────────────────

/**
 * End the browser's session, from any tab. Everything before the first wait happens at once: the id is noted for a
 * retry, the record goes, and nothing more is sent. Null when there is nothing to end; otherwise it settles when the
 * server has answered, or could not be reached.
 *
 * `unless`: a session of this place stays. `callOnly`: the Firestore instance is about to end.
 */
export function endAi({ unless, callOnly = false }: { unless?: Place; callOnly?: boolean } = {}): Promise<void> | null {
  const record = readRecord();
  const ended = record !== null && record.place !== unless;
  if (ended) {
    noteEnding(record.id);
    removeRecord();
  }
  if (starting && starting.place !== unless) {
    stopStart();
    if (!ended) letGo();
  }
  if (!ended) return null;
  dropRun();
  stopWaiting();
  letGo();
  show();
  return endOnServer(record.id, { callOnly }).then(() => {});
}

export const retryEnding = retryEndings;
/** The banner goes; the retries go on. */
export function dismissEnding(): void {
  for (const id of failedEndings()) dismissed.add(id);
  show();
}
export const dismissProblem = (): void => patchAi({ problem: null });

// ── The page ────────────────────────────────────────────

/** The page's projects changed, or which one is open. */
export function feedAi(facts: PageFacts): void {
  feedFacts(facts);
  if (!active) return;
  follow();
  run?.changed();
}

const isOfInterest = (key: string | null): boolean =>
  key === null || key.startsWith(AI_PREFIX) || key.startsWith(INDEX_KEY) || key === LS_PROJECT_PREFS;

/** For as long as the page lives. Returns how to stop: the session itself goes on, for the next load to take up. */
export function startConnectAi(): () => void {
  if (!currentDb()) return () => {};
  active = true;
  const stored = ({ key }: StorageEvent) => {
    if (!isOfInterest(key)) return;
    follow();
    if (!key?.startsWith(AI_PREFIX)) run?.changed();
  };
  const online = () => {
    void retryEndings();
    follow();
  };
  const revoked = (e: Event) => {
    const record = readRecord();
    const { id } = (e as CustomEvent<{ id: string }>).detail;
    if (run && record?.projectId === id && record.place !== 'browser') void endAi();
  };
  const unsubscribe = subscribeSession(follow);
  onEndingsChange(show);
  window.addEventListener('storage', stored);
  window.addEventListener('online', online);
  window.addEventListener('spert:project-access-revoked', revoked);
  if (!hasLocks()) void endAi();
  void retryEndings();
  follow();
  return () => {
    active = false;
    unsubscribe();
    onEndingsChange(() => {});
    stopRetrying();
    window.removeEventListener('storage', stored);
    window.removeEventListener('online', online);
    window.removeEventListener('spert:project-access-revoked', revoked);
    dropRun();
    stopWaiting();
    follows(null);
    letGo();
  };
}
