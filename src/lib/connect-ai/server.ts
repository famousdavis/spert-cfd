// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What Connect AI reads and writes on the server (v0.28.0). `currentDb()` is read at each call: an ending of the
 * account's session replaces the instance, and an ended one refuses everything.
 */
import { deleteDoc, doc, getDocFromServer, onSnapshot, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import { currentDb } from '@/lib/account/instance';
import { APP_VERSION } from '@/lib/constants';
import { SETTINGS_COL } from '@/lib/firestore-helpers';
import { isProjectArchived, sanitizeProjectPrefs } from '@/lib/project-prefs';
import type { AiCopy } from './copy';
import type { CreatedAt } from './record';

const SESSIONS_COL = 'anonymous_sessions';
/** The session's life, renewed by each heartbeat, and the copy's, renewed by each send. The rules refuse over 8 days. */
const LIFE_MS = 7 * 24 * 60 * 60_000;
/** The relay takes an assistant as connected for this long. */
const SEEN_MS = 90_000;

function database(): Firestore {
  const db = currentDb();
  if (!db) throw new Error('Firestore is not initialized.');
  return db;
}
const sessionRef = (id: string) => doc(database(), SESSIONS_COL, id);
const copyRef = (id: string) => doc(database(), SESSIONS_COL, id, 'snapshot', 'current');
const expiry = (): Date => new Date(Date.now() + LIFE_MS);

type Fields = Record<string, unknown>;

function createdAtOf(data: Fields | undefined): CreatedAt | null {
  const v = data?.createdAt as Partial<CreatedAt> | null | undefined;
  return typeof v?.seconds === 'number' && typeof v.nanoseconds === 'number' ? { seconds: v.seconds, nanoseconds: v.nanoseconds } : null;
}
const millisOf = (v: unknown): number | null => (v as { toDate?: () => Date } | null | undefined)?.toDate?.().getTime() ?? null;

/**
 * What the relay wrote at the latest pairing; null when no code was used. A new value means that a code was used.
 * ⚠️ It is compared in memory only: never shown, logged or stored.
 */
const pairingOf = (data: Fields): string | null => (typeof data.tokenHash === 'string' ? data.tokenHash : null);

/** Create a session with exactly the ten fields the rules take. Resolves with the server's time for it. */
export async function createSession(id: string, openProductId: string): Promise<CreatedAt> {
  await setDoc(sessionRef(id), {
    createdAt: serverTimestamp(),
    lastActiveAt: serverTimestamp(),
    browserConnectedAt: serverTimestamp(),
    expiresAt: expiry(),
    openProductId,
    consentWrite: false, // fixed at the create: the rules let no browser change it
    consentRead: true,
    lastSeq: 0,
    appVersion: APP_VERSION,
    appId: 'cfd',
  });
  const createdAt = createdAtOf((await getDocFromServer(sessionRef(id))).data());
  if (!createdAt) throw new Error('The session was not read back.');
  return createdAt;
}

export interface FoundSession {
  createdAt: CreatedAt | null;
  expired: boolean;
  pairing: string | null;
}

/** The stored session as the server has it, or null. Rejects when the server does not answer. */
export async function readSession(id: string): Promise<FoundSession | null> {
  const data = (await getDocFromServer(sessionRef(id))).data();
  if (!data) return null;
  return { createdAt: createdAtOf(data), expired: (millisOf(data.expiresAt) ?? Infinity) < Date.now(), pairing: pairingOf(data) };
}

/** "This browser is here." ⚠️ Never `openProductId`: the connection stays with the project it was made for. */
export const sendHeartbeat = async (id: string): Promise<void> =>
  updateDoc(sessionRef(id), { browserConnectedAt: serverTimestamp(), lastActiveAt: serverTimestamp(), expiresAt: expiry() });

export const sendCopy = async (id: string, copy: AiCopy): Promise<void> =>
  setDoc(copyRef(id), { project: copy, updatedAt: serverTimestamp(), expiresAt: expiry() });

export const deleteCopy = async (id: string): Promise<void> => deleteDoc(copyRef(id));

export interface SessionNews {
  /** The server has no such session, or another one under its id. */
  gone: boolean;
  /** An assistant has used the connection in the last 90 seconds. */
  assistant: boolean;
  pairing: string | null;
}

/** Tell of each change of the session on the server. The heartbeat changes it, so this comes at least every 30 s. */
export function watchSession(id: string, createdAt: CreatedAt, tell: (news: SessionNews) => void): () => void {
  return onSnapshot(sessionRef(id), (snap) => {
    const data = snap.data();
    if (!data) {
      // Offline, the SDK answers from its empty cache that there is none.
      if (!snap.metadata.fromCache) tell({ gone: true, assistant: false, pairing: null });
      return;
    }
    const found = createdAtOf(data);
    const seen = millisOf(data.aiLastSeenAt);
    tell({
      gone: found !== null && (found.seconds !== createdAt.seconds || found.nanoseconds !== createdAt.nanoseconds),
      assistant: seen !== null && Date.now() - seen < SEEN_MS,
      pairing: pairingOf(data),
    });
  }, (err) => console.error('Connect AI: the session was not followed:', err.code));
}

/** Tell when the person archives the project, in any tab or on any device: the account's driver reads the marks once. */
export function watchArchive(uid: string, projectId: string, archived: () => void): () => void {
  return onSnapshot(doc(database(), SETTINGS_COL, uid), (snap) => {
    if (isProjectArchived(sanitizeProjectPrefs(snap.data()?.projectPrefs), projectId)) archived();
  }, (err) => console.error('Connect AI: the archive marks were not followed:', err.code));
}
