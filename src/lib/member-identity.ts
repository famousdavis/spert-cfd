// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What the sharing window shows for one member (v0.25.4, PB E2).
 *
 * Since landing v2.15.13 (A-03) the rules refuse a profile write whose email
 * is not the signed-in account's own, so a member's email can be trusted; a
 * display name never can, because each person chooses their own. Before this
 * the row showed `displayName || email || uid`, so a member with any name
 * showed no email at all, and an owner could not tell a colleague from
 * someone who had named themselves after one.
 *
 * - The current user: "You", and nothing else (unchanged).
 * - A name and an email: the name, with the email beneath it.
 * - A name equal to the email (ignoring case): the email once.
 * - An email and no name: the email.
 * - Neither: the uid, as before.
 *
 * A name or email of only whitespace counts as absent.
 */

import type { MemberProfile } from '@/lib/use-member-profiles';

export interface MemberIdentity {
  /** The row's first line: "You", the name, the email or the uid. */
  primary: string;
  /** The email beneath the name, when there is a name and it differs. */
  secondary: string | null;
}

export function memberIdentity(
  uid: string,
  currentUid: string | null | undefined,
  profile: MemberProfile | undefined,
): MemberIdentity {
  if (currentUid && uid === currentUid) return { primary: 'You', secondary: null };
  const name = (profile?.displayName ?? '').trim();
  const email = (profile?.email ?? '').trim();
  if (name && email) {
    if (name.toLowerCase() === email.toLowerCase()) return { primary: email, secondary: null };
    return { primary: name, secondary: email };
  }
  return { primary: name || email || uid, secondary: null };
}
