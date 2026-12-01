// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The window event the invitation claim dispatches when the server answers with
 * no rows, or refuses (v0.25.3, WI-3). Its detail is `InviteClaimSettledDetail`
 * (`./firebase`, beside `ClaimPendingInvitationsResult`). Rows still arrive as
 * `spert:models-changed`, unchanged.
 *
 * ⚠️ This module imports NOTHING, and must stay that way (WI-3 contract note 26).
 * Seven test files `vi.mock('@/lib/firebase')` with factories that do not carry
 * this name; reading a runtime export a factory lacks throws. A name declared
 * here is never mocked, so the claim module and the landing hook read the same
 * string in every suite.
 */
export const INVITE_CLAIM_SETTLED_EVENT = 'spert:invite-claim-settled';
