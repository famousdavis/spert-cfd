// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import type { ReactNode } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { useInvitationLanding, type InvitationLandingState } from '@/hooks/use-invitation-landing';
import {
  CLAIMING_MESSAGE,
  claimedElsewhereMessage,
  describeClaimFailure,
} from '@/lib/claim-wording';
import { CFD_WORDS } from '@/lib/account/words';
import { invitationSignedOutText } from '@/lib/spert-account';
import { Segments } from './account/segments';
import { SignInChoices } from './account/sign-in';

type Visible = Exclude<InvitationLandingState, { kind: 'idle' }>;

/**
 * What the banner shows. 'pre_auth' with a signed-in user is shown as
 * 'claiming' (WI-3 ruling R10): the claim fires before the page shows the user, and the hook's
 * sign-in edge follows the user one commit later, so that pairing is rendered
 * once. Showing the sign-in buttons to a signed-in person, or nothing (which
 * would unmount the live region), are both wrong there.
 */
type Shown = 'invited' | 'claiming' | 'claimed' | 'claimed_elsewhere' | 'failed';

function shownFor(state: Visible, signedIn: boolean): Shown {
  if (state.kind === 'pre_auth') return signedIn ? 'claiming' : 'invited';
  return state.kind;
}

/** The frame's notice variant for each state (WI-3 plan §3.4): waiting is info, the two successes success, failure caution. */
const VARIANT: Readonly<Record<Shown, string>> = {
  invited: 'sf-notice--info',
  claiming: 'sf-notice--info',
  claimed: 'sf-notice--success',
  claimed_elsewhere: 'sf-notice--success',
  failed: 'sf-notice--caution',
};

/** The invited state: the Account dialog's own two buttons, Terms dialog and errors. */
function Invited() {
  return (
    <div className="flex flex-col gap-2">
      <div className="font-medium"><Segments value={invitationSignedOutText(CFD_WORDS)} /></div>
      <SignInChoices />
    </div>
  );
}

function content(shown: Shown, state: Visible): ReactNode {
  switch (shown) {
    case 'invited':
      return <Invited />;
    case 'claiming':
      return <div>{CLAIMING_MESSAGE}</div>;
    case 'claimed': {
      // R9 makes every claimed row's name non-blank ("Untitled"), so the
      // pre-v0.25.3 fallback "a shared project" can no longer be reached and
      // is gone.
      const names = state.kind === 'claimed' ? state.modelNames : [];
      return (
        <div>
          You&rsquo;ve been added to <span className="font-medium">{names.join(', ')}</span>.
        </div>
      );
    }
    case 'claimed_elsewhere':
      return <div>{claimedElsewhereMessage(state.kind === 'claimed_elsewhere' ? state.apps : [])}</div>;
    case 'failed':
      return <div>{describeClaimFailure(state.kind === 'failed' ? state.settled : null)}</div>;
  }
}

/**
 * Renders the dismissible banner for the ?invite=tokenId landing flow: hidden
 * when the hook is 'idle', otherwise ONE frame notice whose variant follows the
 * state (v0.25.3, WI-3):
 *
 *   invited            — `--info`, 'pre_auth' signed out, with the Google and Microsoft sign-in buttons
 *   claiming           — `--info`, "Verifying invitation…" (also 'pre_auth' signed in, R10)
 *   claimed            — `--success`, "You've been added to …"
 *   claimed_elsewhere  — `--success`, the claim landed in another SPERT app
 *   failed             — `--caution`, no invitation found, refused, or no answer (the hook's `settled`)
 *
 * The root, and the `aria-live="polite"` region inside it, stay the same nodes
 * from the first visible state to the last (WI-3 rulings R8 and contract note
 * 1), so each transition is announced: a claim's result arrives without any
 * page change. The root keeps `role="region"`.
 *
 * v0.22.0 (FRAME26): the frame's notice, first in the notices slot, at the full
 * column width (contract §3). Its text takes the notice's colour; the two
 * sign-in buttons and the "×" keep their own look (not `.sf-notice-dismiss`).
 */
export function InvitationBanner() {
  const { state, dismiss } = useInvitationLanding();
  const { user } = useAuth();

  if (state.kind === 'idle') return null;

  const shown = shownFor(state, user !== null);

  return (
    <div
      role="region"
      aria-label="Invitation banner"
      className={`sf-notice ${VARIANT[shown]}`}
      data-invitation-state={shown}
    >
      <div className="flex-1" aria-live="polite">
        {content(shown, state)}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss invitation banner"
        className="flex-none rounded px-2 py-0.5 hover:bg-black/5 dark:hover:bg-white/10"
      >
        ×
      </button>
    </div>
  );
}
