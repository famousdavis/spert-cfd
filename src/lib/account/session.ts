// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Signing in and out (v0.27.0): the one owner of the account session. Outside
 * React, so that the order of the steps is the order of the code.
 *
 * No step changes this browser's own projects, their settings or their tile
 * colours: a sign-in or a sign-out only decides which place the page shows.
 *
 * ⚠️ Firebase calls the auth listener with null BEFORE `signOut` resolves, so
 * `signOut` is the last step of an ending, and nothing after it touches a store.
 */
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider, microsoftProvider } from '@/lib/firebase';
import { claimPendingInvitationsAndNotify } from '@/lib/claim-pending-invitations';
import { clearCloudSetAsideNotices } from '@/lib/cloud-load-notices';
import { LS_ACTIVE_PROJECT } from '@/lib/constants';
import { createFirestoreDriver } from '@/lib/firestore-driver';
import { SESSION_KEY, clearPendingInviteToken } from '@/lib/invite-capture';
import { writeUserProfile } from '@/lib/profile-writes';
import { endAi } from '@/lib/connect-ai/session';
import { SETUP_FAILED, signedOutAnnouncement, type Provider } from '@/lib/spert-account';
import type { StorageDriver } from '@/lib/storage-driver';
import { pointsAtAccount } from './boot';
import { closedGate } from './gate';
import { currentDb, replaceFirestore } from './instance';
import { KEYS, readKey, removeKey, writeKey } from './keys';
import { codeOf, currentLife, nextLife, within, type Life } from './life';
import { invitationAnswer, refreshCandidates, runAccountPhase, type Settle } from './offer';
import { currentPage, leaveField } from './page';
import { CLOSED_OFFER, gated, getSession, patchSession } from './store';
import { forgetAcceptance, forgetOwed, passesTerms, recordAcceptance } from './terms';
import { browserDriver, takeTouched } from './touched';
import { CFD_WORDS } from './words';

const RESTORE_MS = 8_000;
/** How long a sign-out by choice waits for what is unsent, before it asks. */
const FLUSH_MS = 5_000;
/** How long it waits for the server to end a Connect AI session (v0.28.0). It is tried again later. */
const AI_MS = 3_000;

/** The person shown, with the driver of their session. */
let settled: { user: User; driver: StorageDriver; settle: Settle | null } | null = null;
/** Set before the sign-in window opens: the SDK reports the person before the window's promise resolves. */
let windowOpen: Provider | null = null;
let signingOutHere = false;
/** "Continue without signing in" was chosen: auth's own late answer signs nobody in. */
let continuing = false;
let firstReport = true;
let restoreTimer: ReturnType<typeof setTimeout> | undefined;
let chain: Promise<void> = Promise.resolve();

// ── Becoming signed in ─────────────────────────────────

const inviteWaiting = (): boolean => {
  try {
    return sessionStorage.getItem(SESSION_KEY) !== null;
  } catch {
    return false;
  }
};

/** What decides whether the offer opens by itself. The first settle with no invitation uses the old mode up. */
function noteSettle(interactive: boolean, life: Life): Settle {
  const invitation = inviteWaiting() ? invitationAnswer(life) : null;
  const oldMode = readKey(KEYS.oldMode);
  if (!invitation) removeKey(KEYS.oldMode);
  return { interactive, oldMode, touched: takeTouched(), invitation };
}

async function settleSignedIn(user: User, provider: Provider | null, life: Life): Promise<void> {
  if (getSession().status === 'signedOut') {
    // This browser's projects are on the screen: what is being typed goes to them first.
    await leaveField();
    if (!life.live()) return;
    void endAi({ unless: `account:${user.uid}` }); // an assistant connected to a project of this browser
    closeGate();
  }
  const db = currentDb();
  if (!db) return;
  writeKey(KEYS.hint, '1');
  const driver = gated(createFirestoreDriver(user.uid, db));
  settled = { user, driver, settle: noteSettle(provider !== null, life) };
  driver.onSaveLost?.(() => { if (life.live()) patchSession({ saveLost: true }); });
  clearTimeout(restoreTimer);
  patchSession({
    status: 'signedIn', user, driver, gateOpen: false, restoreTimedOut: false, notice: null, announcement: '',
    signInFailure: null,
  });
  claimPendingInvitationsAndNotify(user);
  writeUserProfile(user);
  void recordAcceptance(user, provider !== null, life, () =>
    patchSession({ signInFailure: { code: SETUP_FAILED, provider: provider ?? 'google' } }));
}

/**
 * The page has read the account's list, or could not (`read` false). Either
 * way the page may write into the account from now on.
 */
export function accountListSettled(driver: StorageDriver, read: boolean): void {
  if (!settled || settled.driver !== driver) return;
  if (!getSession().gateOpen) patchSession({ gateOpen: true });
  if (!read) return;
  const { settle, user } = settled;
  settled.settle = null;
  if (!settle) return refreshCandidates();
  runAccountPhase(user.uid, settle).catch((err: unknown) => {
    console.error('What this browser can offer the account was not read:', codeOf(err));
  });
}

// ── Endings ────────────────────────────────────────────

/** From here until the gate opens nothing the page holds can be saved anywhere. */
function closeGate(): void {
  patchSession({ driver: closedGate, gateOpen: false });
  currentPage()?.reset();
}

/** `others`: unsent work of a kind no hold can keep. `refused`: this browser had no room for a hold. */
interface Ended { kept: boolean; others: boolean; refused: boolean }

/**
 * What every ending shares, with no wait in it. ⚠️ The order matters: the
 * driver stops before its instance ends (a save timer would throw on an ended
 * one), and the holds are written from the driver's memory before it stops.
 */
function endSession(how: 'keep' | 'anyway', next: 'browser' | 'person'): Ended {
  const ending = settled;
  settled = null;
  const others = ending?.driver.unsentWork?.().others ?? false;
  nextLife();
  takeTouched();
  clearTimeout(restoreTimer);
  closeGate();
  clearCloudSetAsideNotices();
  ending?.driver.dispose?.();
  const ended = ending?.driver.endSession?.(how) ?? { held: [], notHeld: [] };
  replaceFirestore();
  const blank = {
    user: null, restoreTimedOut: false, signingOut: false, question: null, notice: null, saveLost: false,
    signInFailure: null, candidates: [], offer: CLOSED_OFFER,
  };
  if (next === 'browser') {
    forgetSession();
    patchSession({ ...blank, status: 'signedOut', driver: gated(browserDriver()), gateOpen: true });
  } else {
    // The hint and the acceptance are the next person's now.
    forgetOwed(ending?.user.uid);
    patchSession({ ...blank, status: 'restoring' });
  }
  return { kept: ended.held.length > 0, others, refused: ended.notHeld.length > 0 };
}

function forgetSession(): void {
  removeKey(KEYS.hint);
  forgetAcceptance();
  forgetOwed();
}

/** ⚠️ Always last: the null this brings comes before it resolves. */
async function leaveFirebase(): Promise<void> {
  if (!auth) return;
  signingOutHere = true;
  try {
    await signOut(auth);
  } catch (err) {
    console.error('Sign-out failed:', codeOf(err));
  } finally {
    signingOutHere = false;
  }
}

/**
 * At most 3 s for the server. False: something else ended the session meanwhile, and has done the rest.
 *
 * With an account settled the window is open and busy for as long: the question's buttons are gone, and nothing can be
 * changed that this sign-out would lose. With none ("Continue without signing in" before the Terms were answered)
 * there is neither, so nothing is shown; but the sign-in under way is over now, or it could still settle in the wait.
 */
async function waitForAi(ending: Promise<void>): Promise<boolean> {
  const shown = settled !== null;
  const life = shown ? currentLife() : nextLife();
  if (shown) patchSession({ signingOut: true, question: null, dialogOpen: true });
  await within(life, ending, AI_MS).catch(() => {});
  return life.live() && (shown || getSession().status === 'restoring');
}

async function endByChoice(how: 'keep' | 'anyway', keepInvite: boolean): Promise<void> {
  // ⚠️ Before the wait: an ending that comes during it leaves the invitation, for the next person here to meet.
  if (!keepInvite) clearPendingInviteToken();
  // The assistant's connection next, while the account's session is still whole (v0.28.0). Without one, no wait.
  const ending = endAi();
  if (ending && !(await waitForAi(ending))) return;
  const { refused } = endSession(how, 'browser');
  patchSession({
    dialogOpen: false,
    announcement: signedOutAnnouncement(CFD_WORDS),
    // The question already said what cannot be kept: this is only what storage refused.
    notice: refused ? { kind: 'choice', kept: false, lost: true } : null,
  });
  await leaveFirebase();
}

// ── Auth's reports ─────────────────────────────────────

async function onNobody(): Promise<void> {
  if (!settled) {
    // Nobody was signed in here: what a session left behind goes, and nothing else changes.
    forgetSession();
    if (getSession().status !== 'signedOut') showBrowser();
    return;
  }
  const life = currentLife();
  await leaveField();
  if (!life.live()) return; // a sign-out by choice ended it meanwhile
  void endAi({ unless: 'browser', callOnly: true });
  const { kept, others, refused } = endSession('keep', 'browser');
  patchSession({ notice: { kind: 'elsewhere', kept, lost: others || refused } });
}

function showBrowser(): void {
  clearTimeout(restoreTimer);
  patchSession({ status: 'signedOut', user: null, driver: gated(browserDriver()), gateOpen: true, restoreTimedOut: false });
}

async function onPerson(user: User, provider: Provider | null): Promise<void> {
  if (settled?.user.uid === user.uid) return;
  if (settled) {
    const life = currentLife();
    await leaveField();
    if (life.live()) {
      clearPendingInviteToken();
      void endAi({ unless: `account:${user.uid}`, callOnly: true });
      endSession('keep', 'person');
    }
  }
  if (continuing && !provider) return;
  const life = nextLife();
  if (await passesTerms(user, provider !== null, life)) {
    if (life.live()) await settleSignedIn(user, provider, life);
    return;
  }
  if (!life.live()) return;
  await leaveField();
  if (!life.live()) return;
  void endAi({ callOnly: true });
  const { others, refused } = endSession('keep', 'browser');
  patchSession({ notice: { kind: 'terms', kept: false, lost: others || refused } });
  await leaveFirebase();
}

/** The auth listener. Reports are handled one at a time, in order. */
export function onAuthReport(user: User | null): Promise<void> {
  // Read now, as it arrives: both can have changed when its turn comes.
  const ours = signingOutHere;
  const provider = windowOpen;
  if (firstReport && user && readKey(KEYS.oldMode) === 'cloud' && pointsAtAccount()) removeKey(LS_ACTIVE_PROJECT);
  firstReport = false;
  chain = chain
    .then(() => (user ? onPerson(user, provider) : ours ? undefined : onNobody()))
    .catch((err: unknown) => console.error('Handling a sign-in or a sign-out failed:', codeOf(err)));
  return chain;
}

// ── What the page calls ────────────────────────────────

function waitForRestore(): void {
  clearTimeout(restoreTimer);
  restoreTimer = setTimeout(() => patchSession({ restoreTimedOut: true }), RESTORE_MS);
}

/** Listen to auth, for as long as the page lives. Returns how to stop. */
export function startSession(): () => void {
  if (!auth) return () => {};
  if (getSession().status === 'restoring') waitForRestore();
  return onAuthStateChanged(auth, (user) => { void onAuthReport(user); });
}

/** "Try again": another 8 s. */
export function retryRestore(): void {
  if (getSession().status !== 'restoring') return;
  patchSession({ restoreTimedOut: false });
  waitForRestore();
}

/** Open the sign-in window. ⚠️ Only once the person has agreed to the current Terms in this browser. */
export async function signIn(provider: Provider): Promise<void> {
  const chosen = provider === 'google' ? googleProvider : microsoftProvider;
  if (!auth || !chosen || windowOpen || getSession().status !== 'signedOut') return;
  windowOpen = provider;
  patchSession({ signingIn: provider, signInFailure: null });
  try {
    await signInWithPopup(auth, chosen);
  } catch (err) {
    if (getSession().status !== 'signedOut') return; // signed in meanwhile, in another tab: nothing failed
    forgetAcceptance(); // the next person to sign in here is asked for the Terms
    patchSession({ signInFailure: { code: codeOf(err), provider } });
  } finally {
    windowOpen = null;
    patchSession({ signingIn: null });
  }
}

let questionKeepsInvite = false;

/** Send what is unsent, for at most 5 s, and ask when some of it has still not reached the account. */
export async function signOutByChoice(keepInvite = false): Promise<void> {
  const { signingOut, question } = getSession();
  if (!settled || signingOut || question) return;
  const life = currentLife();
  const { driver } = settled;
  patchSession({ signingOut: true });
  await leaveField();
  if (!life.live()) return;
  await within(life, driver.flush(), FLUSH_MS).catch(() => {}); // what did not go is asked about
  if (!life.live()) return;
  const unsent = driver.isUnsent?.() ? driver.unsentWork?.() : undefined;
  if (!unsent) return endByChoice('keep', keepInvite);
  questionKeepsInvite = keepInvite;
  patchSession({ signingOut: false, question: { canKeep: unsent.projects.length > 0, lost: unsent.others } });
}

/** ⚠️ The driver is stopped only here, after the answer: at "Stay signed in" it goes on saving. */
export async function answerQuestion(answer: 'stay' | 'keep' | 'anyway'): Promise<void> {
  if (!getSession().question) return;
  if (answer === 'stay') patchSession({ question: null });
  else await endByChoice(answer, questionKeepsInvite);
}

/** After 8 s without an answer. Auth decides, not the click: someone signed in is signed out, by choice; the invitation stays. */
export async function continueWithoutSigningIn(): Promise<void> {
  if (!auth || continuing || getSession().status !== 'restoring') return;
  continuing = true;
  clearTimeout(restoreTimer);
  patchSession({ restoreTimedOut: false }); // "Loading…" until auth has answered
  try {
    await auth.authStateReady();
    if (settled) await signOutByChoice(true);
    else if (auth.currentUser) await endByChoice('keep', true);
    else await onNobody();
    await chain; // auth's own report of that person
  } finally {
    continuing = false;
  }
}
