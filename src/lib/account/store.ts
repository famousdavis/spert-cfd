// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What the account session shows the page (v0.27.0). Signed in means the
 * account; there is no storage mode. `session.ts` and `offer.ts` change it.
 *
 *   restoring   a session may live here: neither place's projects are shown
 *   signedOut   this browser's projects
 *   signedIn    the account's
 */
import type { User } from 'firebase/auth';
import './boot'; // first: it writes the hint read below
import { auth } from '@/lib/firebase';
import type { Provider } from '@/lib/spert-account';
import type { StorageDriver } from '@/lib/storage-driver';
import type { Candidate } from './candidates';
import { closedGate } from './gate';
import { KEYS, readKey } from './keys';
import type { Moved } from './move';
import { browserDriver } from './touched';

export interface MoveResult {
  moved: Moved[];
  failed: Array<{ name: string; reason: string }>;
  /** Moved, but the account had no room for the colour and archive. */
  noRoom: number;
  /** "Keep a copy" was ticked, and this browser had no room to mark them. */
  unmarked: number;
}

export interface Offer {
  open: boolean;
  /** The first visit after the release: the dialog says what changed. */
  firstVisit: boolean;
  moving: boolean;
  result: MoveResult | null;
}
export const CLOSED_OFFER: Offer = { open: false, firstVisit: false, moving: false, result: null };

export interface Session {
  status: 'restoring' | 'signedOut' | 'signedIn';
  user: User | null;
  /** Where the page reads. `writeTarget()` is where it writes. */
  driver: StorageDriver;
  /** False until the account's first list has been read, or has failed. */
  gateOpen: boolean;
  /** No answer within 8 s. */
  restoreTimedOut: boolean;
  signingIn: Provider | null;
  /** For `signInErrorMessage`. */
  signInFailure: { code: string; provider: Provider } | null;
  signingOut: boolean;
  /** "Some changes haven't reached your account yet." `lost`: some of them cannot be kept here. */
  question: { canKeep: boolean; lost: boolean } | null;
  /** How the last session ended. Shown only while signed out. */
  notice: { kind: 'terms' | 'elsewhere' | 'choice'; kept: boolean; lost: boolean } | null;
  /** A save was given up, or a value lost by name. */
  saveLost: boolean;
  dialogOpen: boolean;
  announcement: string;
  candidates: Candidate[];
  offer: Offer;
}

const BLANK = {
  user: null, restoreTimedOut: false, signingIn: null, signInFailure: null, signingOut: false, question: null,
  notice: null, saveLost: false, dialogOpen: false, announcement: '', candidates: [], offer: CLOSED_OFFER,
};
const signedOut = (): Session => ({ ...BLANK, status: 'signedOut', driver: browserDriver(), gateOpen: true });

function initial(): Session {
  if (!auth || readKey(KEYS.hint) === null) return signedOut();
  return { ...BLANK, status: 'restoring', driver: closedGate, gateOpen: false };
}

let state: Session = initial();
const listeners = new Set<() => void>();

export const getSession = (): Session => state;
const onServer = signedOut();
/** The server knows no hint. */
export const getServerSession = (): Session => onServer;

export function patchSession(next: Partial<Session>): void {
  state = { ...state, ...next };
  for (const listener of [...listeners]) listener();
}

export function subscribeSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Where the page writes: nowhere, while it shows neither place. */
export const writeTarget = (): StorageDriver => (state.gateOpen ? state.driver : closedGate);
