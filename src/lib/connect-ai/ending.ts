// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Ending a session on the server, and trying again when it could not be reached (v0.28.0). Each session has a key of
 * its own, written before the first attempt: closing the tab during it then loses nothing.
 */
import { codeOf } from '@/lib/account/life';
import { keysWith, readKey, removeKey, writeKey } from '@/lib/account/keys';
import { callTeardownAiSession } from '@/lib/callables';
import { AI_PREFIX } from './record';
import { deleteCopy } from './server';

const ENDING_PREFIX = `${AI_PREFIX}ending:`;
/** After this long an attempt has failed. */
const LIMIT_MS = 10_000;
/** How long the call waits for the copy's own delete: Functions may answer when Firestore does not. */
const DELETE_MS = 1_500;

/** An attempt that failed. A first one still under way is only noted: the banner waits for its answer. */
const FAILED = 'failed';

const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

let changed: () => void = () => {};
/** Called when what `failedEndings` answers may have changed in this tab. */
export function onEndingsChange(listener: () => void): void {
  changed = listener;
}

export function noteEnding(id: string): void {
  if (readKey(ENDING_PREFIX + id) === null) writeKey(ENDING_PREFIX + id, 'noted');
}
export const failedEndings = (): string[] =>
  keysWith(ENDING_PREFIX).filter((k) => readKey(k) === FAILED).map((k) => k.slice(ENDING_PREFIX.length));

async function attempt(id: string, callOnly: boolean): Promise<void> {
  if (navigator.onLine === false) throw new Error('offline');
  // The server's call deletes the copy too. This is first so that the copy goes even where the call fails.
  if (!callOnly) await Promise.race([deleteCopy(id).catch(() => {}), wait(DELETE_MS)]);
  await callTeardownAiSession({ sessionId: id });
  removeKey(ENDING_PREFIX + id); // also when the answer comes after the limit
  changed();
}

const running = new Map<string, Promise<boolean>>();

async function tryToEnd(id: string, callOnly: boolean): Promise<boolean> {
  try {
    await Promise.race([
      attempt(id, callOnly),
      wait(LIMIT_MS).then(() => { throw new Error('no answer'); }),
    ]);
    return true;
  } catch (err) {
    console.error('Connect AI: the session was not ended on the server:', codeOf(err));
    // Unless another tab has ended it meanwhile.
    if (readKey(ENDING_PREFIX + id) !== null) writeKey(ENDING_PREFIX + id, FAILED);
    changed();
    return false;
  }
}

/** End one session on the server. `callOnly`: the Firestore instance is about to end. True once the server has done it. */
export function endOnServer(id: string, { callOnly = false } = {}): Promise<boolean> {
  noteEnding(id);
  let ending = running.get(id);
  if (!ending) {
    ending = tryToEnd(id, callOnly).finally(() => running.delete(id));
    running.set(id, ending);
  }
  return ending;
}

/** At each page load, on `online`, and with "Try again". */
export async function retryEndings(): Promise<void> {
  await Promise.all(keysWith(ENDING_PREFIX).map((k) => endOnServer(k.slice(ENDING_PREFIX.length))));
}
