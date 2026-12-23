// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Centralized wrappers for the suite-wide Cloud Functions. Replaces
 * the prior pattern of lazy `getXxx()` factories returning `null` and
 * per-call-site null checks (Lesson 61): the Firebase SDK's response
 * to a missing Functions instance is a `TypeError: Cannot read
 * properties of null` deep inside `httpsCallable`, which is opaque to
 * the user and to logs.
 *
 * `requireFunctions()` throws an actionable error string instead, and
 * the named `callXxx` wrappers unwrap the `r.data` envelope so call
 * sites work with a clean Promise<Result>. Mirrors the Forecaster
 * post-PR2 callables module — same ergonomics.
 */

import { httpsCallable } from 'firebase/functions';
import {
  functions,
  type SendInvitationEmailInput,
  type SendInvitationEmailResult,
  type ClaimPendingInvitationsResult,
  type RevokeInviteResult,
  type ResendInviteResult,
} from './firebase';

function requireFunctions() {
  if (!functions) throw new Error('Firebase Functions not initialized.');
  return functions;
}

export async function callSendInvitationEmail(
  input: SendInvitationEmailInput,
): Promise<SendInvitationEmailResult> {
  const r = await httpsCallable<
    SendInvitationEmailInput,
    SendInvitationEmailResult
  >(requireFunctions(), 'sendInvitationEmail')(input);
  return r.data;
}

/**
 * Argless by design (Lesson 26 + Q2): the server reads the caller from the
 * ID token. Who may claim is the SERVER's decision (its provider allowlist,
 * landing v2.5.34), not the client's. Until v0.25.3 this comment called an
 * `emailVerified` short-circuit in AuthContext the "one source of truth for
 * who is allowed to invoke this CF"; that guard stopped every Microsoft
 * sign-in, which Firebase always marks unverified, and is gone (WI-3). The
 * only caller is `claim-pending-invitations.ts`, which checks the kill switch
 * and the Functions instance, and nothing else.
 */
export async function callClaimPendingInvitations(): Promise<ClaimPendingInvitationsResult> {
  const r = await httpsCallable<
    Record<string, never>,
    ClaimPendingInvitationsResult
  >(requireFunctions(), 'claimPendingInvitations')({});
  return r.data;
}

export async function callRevokeInvite(
  tokenId: string,
): Promise<RevokeInviteResult> {
  const r = await httpsCallable<{ tokenId: string }, RevokeInviteResult>(
    requireFunctions(),
    'revokeInvite',
  )({ tokenId });
  return r.data;
}

export async function callResendInvite(
  tokenId: string,
): Promise<ResendInviteResult> {
  const r = await httpsCallable<{ tokenId: string }, ResendInviteResult>(
    requireFunctions(),
    'resendInvite',
  )({ tokenId });
  return r.data;
}

// ── Connect AI (v0.28.0). Neither asks who is signed in: a session belongs to a browser. ──

/** A pairing code for this session. ⚠️ Never log or store it. */
export async function callGeneratePairingCode(input: { sessionId: string }): Promise<{ code: string }> {
  const r = await httpsCallable<{ sessionId: string }, { code: string }>(requireFunctions(), 'generatePairingCode')(input);
  return r.data;
}

/** End a session: the server deletes it, its copy and its codes. One that is already gone is no error. */
export async function callTeardownAiSession(input: { sessionId: string }): Promise<void> {
  await httpsCallable<{ sessionId: string }, unknown>(requireFunctions(), 'teardownAiSession')(input);
}
