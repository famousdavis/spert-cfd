// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { InviteClaimSettledDetail } from './firebase';

/**
 * What the invitation banner says about a claim (v0.25.3, WI-3). Every sentence
 * is built from the claim callable's answer and nothing else: rows, no rows, a
 * rejection code, or no answer at all. None reads the invitation document.
 *
 * Kept OUT of `invitation-errors.ts` on purpose (WI-3 plan, W6):
 * `mapInvitationError` serves the owner's send, resend and revoke flows, already
 * scores 16 against a complexity threshold of 15 (in the lint baseline), and is
 * in Stryker's mutate set. Claim codes are mapped here, in their own function.
 * This file is NOT in the mutate set (`stryker.config.json` lists files by name).
 *
 * Outcome 2's sentence names no work ("project" or otherwise): an invitation can
 * land in another SPERT app, whose noun differs.
 */

/** The claim callable's id for this app (its `claimed[].appId`). Never `APP_ID` ('spert-cfd'), the consent id. */
export const THIS_APP_ID = 'spertcfd';

/**
 * Copied from `APP_NAMES_BY_APP_ID` in
 * `spert-landing-page/functions/src/invitationMailer.tsx` at `da59618`, so the
 * banner names each app as the invitation email does. An id the map does not
 * know is shown raw (WI-3 ruling R5); that cannot happen while the server's
 * `SUPPORTED_APP_IDS` holds exactly these keys.
 */
export const APP_NAMES_BY_APP_ID: Readonly<Partial<Record<string, string>>> = {
  spertahp: 'SPERT AHP',
  spertcfd: 'SPERT CFD',
  ganttapp: 'GanttApp',
  spertforecaster: 'SPERT Forecaster',
  spertstorymap: 'SPERT Story Map',
  spertscheduler: 'SPERT Scheduler',
  myscrumbudget: 'MyScrumBudget',
};

/**
 * The name shown for a claimed row whose name is empty or missing (WI-3 ruling
 * R9): the server's own fallback word, which it applies only to a missing name,
 * so an empty one reaches the client as `''`.
 */
export const UNTITLED = 'Untitled';

/** An own-property lookup, so an id or code such as `constructor` never reads `Object.prototype`. */
function lookup(map: Readonly<Partial<Record<string, string>>>, key: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}

export function appDisplayName(appId: string): string {
  return lookup(APP_NAMES_BY_APP_ID, appId) ?? appId;
}

/** "A" · "A and B" · "A, B and C". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * Outcome 1's hint in local storage mode (WI-3 ruling R13, its CFD wording in
 * WI3-RULINGS-cfd): a claimed project lives in the cloud, so a local list does
 * not show it. DASH26 R26 keeps an invitee who has local projects in local mode
 * by design. "Cloud Storage" and "Storage" are CFD's own labels: the Settings
 * tab's Storage section, whose option and the account chip's window are both
 * called Cloud Storage.
 */
export function claimedLocalHint(count: number): string {
  return `Switch to Cloud Storage in Settings → Storage to view ${count > 1 ? 'them' : 'it'}.`;
}

/** Outcome 2: rows were claimed, none of them for this app. `apps` are display names, de-duplicated in claim order. */
export function claimedElsewhereMessage(apps: readonly string[]): string {
  const where = listNames(apps);
  const open = apps.length > 1 ? 'Open those apps to see them.' : `Open ${where} to see it.`;
  return `Your invitation was accepted in ${where}, not in ${appDisplayName(THIS_APP_ID)}. ${open}`;
}

/** The waiting state: signed in, the claim in flight. */
export const CLAIMING_MESSAGE = 'Verifying invitation…';

/** Outcome 5: the 30-second timer fired with no answer. Also the wording for any code not mapped below (W6). */
export const CLAIM_TIMEOUT_MESSAGE =
  "We couldn't confirm your invitation. Check your connection, then open the link from your invitation email to try again.";

/**
 * Outcome 3: the server answered with no rows. WI-3 ruling R15's wording: the
 * server claims only `pending` rows, so a member who opens the email's link
 * again also gets here. A null or empty email reads "the account you signed in
 * with" (R4, and Forecaster's build note 6).
 */
export function claimNoneMessage(email: string | null): string {
  const who = email ? email : 'the account you signed in with';
  return (
    `No pending invitation was found for ${who}. If you have already accepted it, you should already have access. ` +
    'Otherwise, check that this is the address the invitation was sent to, or ask the person who invited you to send a new one.'
  );
}

const TEMPORARY_MESSAGE =
  'A temporary problem stopped the invitation from being accepted. Open the link from your invitation email to try again — the invitation is still pending.';

const CLAIM_ERROR_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  'functions/failed-precondition':
    "Invitations can't be accepted with this sign-in method because its email address isn't verified. Sign in with Google or Microsoft instead.",
  'functions/unauthenticated':
    'Your session expired before the invitation could be accepted. Sign in again, then open the link from your invitation email.',
  'functions/unavailable': TEMPORARY_MESSAGE,
  'functions/internal': TEMPORARY_MESSAGE,
  'functions/deadline-exceeded': TEMPORARY_MESSAGE,
};

/** Outcome 4: the claim was refused. By code only; an unmapped code gets the timeout wording, never the server's message. */
export function claimErrorMessage(code: string): string {
  return lookup(CLAIM_ERROR_MESSAGES, code) ?? CLAIM_TIMEOUT_MESSAGE;
}

/** The `failed` state's sentence. `null` means the timer fired before any answer. */
export function describeClaimFailure(settled: InviteClaimSettledDetail | null): string {
  if (settled === null) return CLAIM_TIMEOUT_MESSAGE;
  if (settled.outcome === 'none') return claimNoneMessage(settled.email);
  return claimErrorMessage(settled.code);
}
