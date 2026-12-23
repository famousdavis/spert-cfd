// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * User-profile writes. Mirrors the same payload into two Firestore
 * collections:
 *
 *   - PROFILES_COL (`spertcfd_profiles`) — this app's own profile row.
 *     The sharing window's member list reads it by uid for each
 *     member's name and email (use-member-profiles.ts).
 *   - `spertsuite_profiles` — the suite-wide mirror (v0.9.0); the
 *     member list falls back to it for someone who has not signed in
 *     here.
 *
 * Nothing resolves an email to a uid from either row: since landing
 * v2.6.3 (SH-1) the invitation function looks the invitee up in
 * Firebase Auth, because a profile is self-written. Since landing
 * v2.15.13 (A-03) the rules refuse a profile write whose email is not
 * the signed-in account's own; the display name is still the person's
 * own choice. (Until v0.25.4 this header said the rows existed for
 * email→uid resolution.)
 *
 * displayName is denormalized at write time so Microsoft AD's
 * "Last, First Middle" convention becomes "First Middle Last"
 * before either row lands. The Cloud Function on the server side
 * also normalizes defensively (mailHeaders.ts) but doing it at write
 * time means the auto-add notification email's From-line renders
 * cleanly without RFC 5322 quoting workarounds.
 *
 * Both writes use `{ merge: true }` and are fire-and-forget. Errors
 * are logged but never thrown to the caller — this is a background
 * sync; a refused write or a transient Firestore unavailability must
 * not block sign-in. (Until v0.25.3 this named "an unverified Microsoft
 * personal account": personal Microsoft accounts cannot sign in to SPERT at
 * all, and neither profile rule checks email verification.)
 *
 * Extraction note (Lesson 57): the canonical pattern is to split
 * extraction across two commits (create new module, then wire +
 * remove old) for `git bisect` safety. CFD has exactly one caller
 * (auth-context.tsx) so a single commit is bisect-safe — there's no
 * intermediate state where two implementations of writeUserProfile
 * coexist. Preserved here as a deliberate deviation from the
 * canonical, documented in this commit's body.
 */

import { type User } from 'firebase/auth';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { currentDb } from './account/instance';
import { PROFILES_COL } from './firestore-helpers';
import { denormalizeLastFirst } from './auth-name';

const SUITE_PROFILES_COL = 'spertsuite_profiles';

interface ProfilePayload {
  displayName: string;
  email: string;
  photoURL: string | null;
  updatedAt: ReturnType<typeof serverTimestamp>;
}

function buildPayload(user: User): ProfilePayload {
  return {
    displayName: denormalizeLastFirst(user.displayName ?? ''),
    email: (user.email ?? '').toLowerCase(),
    photoURL: user.photoURL ?? null,
    // serverTimestamp() is a FieldValue sentinel — must be assigned
    // last so it survives any payload spread/transformation upstream
    // (Lesson 29 — sanitizers strip FieldValues, so they must be
    // re-attached after sanitize, or set last as here).
    updatedAt: serverTimestamp(),
  };
}

export function writeUserProfile(user: User): void {
  const db = currentDb();
  if (!db) return;
  const payload = buildPayload(user);
  setDoc(doc(db, PROFILES_COL, user.uid), payload, { merge: true }).catch(
    (err) => {
      console.error(
        'Failed to update profile:',
        (err as { code?: string }).code ?? 'unknown',
      );
    },
  );
  setDoc(doc(db, SUITE_PROFILES_COL, user.uid), payload, {
    merge: true,
  }).catch((err) => {
    console.error(
      'Failed to update suite profile:',
      (err as { code?: string }).code ?? 'unknown',
    );
  });
}

// Re-exports used by tests so they don't have to duplicate the
// collection name string.
export { PROFILES_COL, SUITE_PROFILES_COL };
