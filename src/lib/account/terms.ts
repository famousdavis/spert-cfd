// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The Terms check and the acceptance record (v0.27.0). The stored acceptance is
 * this browser's; `tosPending` is a record it still owes `users/{uid}`.
 */
import type { User } from 'firebase/auth';
import { doc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { APP_ID, LS_TOS_ACCEPTED_VERSION, TOS_VERSION } from '@/lib/constants';
import { currentDb } from './instance';
import { KEYS, readJson, readKey, removeKey, writeKey } from './keys';
import { codeOf, within, type Life } from './life';

/** How long the check waits for the account. */
const READ_MS = 30_000;

export const acceptanceCurrent = (): boolean => readKey(LS_TOS_ACCEPTED_VERSION) === TOS_VERSION;
export const storeAcceptance = (): void => { writeKey(LS_TOS_ACCEPTED_VERSION, TOS_VERSION); };
export const forgetAcceptance = (): void => removeKey(LS_TOS_ACCEPTED_VERSION);

const noteOwed = (uid: string): void => { writeKey(KEYS.tosPending, JSON.stringify({ uid, version: TOS_VERSION })); };

function owedBy(): string | null {
  const owed = readJson<{ uid?: string; version?: string }>(KEYS.tosPending);
  return owed?.version === TOS_VERSION && typeof owed.uid === 'string' ? owed.uid : null;
}

/** `uid`: only that person's. */
export function forgetOwed(uid?: string): void {
  if (uid === undefined || readJson<{ uid?: string }>(KEYS.tosPending)?.uid === uid) removeKey(KEYS.tosPending);
}

/**
 * Whether this person may go on. `agreed`: they agreed in this page just now;
 * another tab can have removed the stored acceptance since. Reads the account
 * only when this browser knows nothing, and never waits for a write. An account
 * that cannot be read lets them through: the next load checks again.
 */
export async function passesTerms(user: User, agreed: boolean, life: Life): Promise<boolean> {
  // The release before owed a record, and did not say whose or for which Terms: it is the first person checked's, and
  // for the ones accepted here. Accepted before the Terms changed, it is owed no more.
  if (readKey(KEYS.tosPending) === '*') {
    if (acceptanceCurrent()) noteOwed(user.uid);
    else forgetOwed();
  }
  if (agreed) storeAcceptance();
  const db = currentDb();
  if (agreed || acceptanceCurrent() || owedBy() === user.uid || !db) return true;
  try {
    const record = await within(life, getDocFromServer(doc(db, 'users', user.uid)), READ_MS);
    if (record.data()?.tosVersion !== TOS_VERSION) return false;
    storeAcceptance();
  } catch (err) {
    console.error('Failed to check consent record:', codeOf(err));
  }
  return true;
}

/** `appId` only with the first record of all: another SPERT app may have written it. */
async function writeRecord(user: User, life: Life): Promise<void> {
  const db = currentDb();
  if (!db) return;
  const ref = doc(db, 'users', user.uid);
  const stored = await getDocFromServer(ref);
  if (!life.live() || stored.data()?.tosVersion === TOS_VERSION) return;
  const record = {
    acceptedAt: serverTimestamp(),
    tosVersion: TOS_VERSION,
    privacyPolicyVersion: TOS_VERSION,
    authProvider: user.providerData[0]?.providerId ?? 'unknown',
  };
  await (stored.exists() ? setDoc(ref, record, { merge: true }) : setDoc(ref, { ...record, appId: APP_ID }));
}

/**
 * After a settle, never awaited: after a sign-in here, or for a record still owed. A failure signs nobody out.
 * Noted as owed until it is known to be there: a page can go before the account answers.
 */
export async function recordAcceptance(user: User, signedInHere: boolean, life: Life, onFailed: () => void): Promise<void> {
  if (signedInHere) noteOwed(user.uid);
  else if (owedBy() !== user.uid) return;
  try {
    await writeRecord(user, life);
    if (life.live()) forgetOwed(user.uid);
  } catch (err) {
    if (!life.live()) return;
    console.error('Failed to write consent record:', codeOf(err));
    onFailed();
  }
}
