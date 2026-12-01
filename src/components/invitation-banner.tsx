// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useState, type ReactNode } from 'react';
import { useAuth } from '@/contexts/auth-context';
import { useProjectList } from '@/contexts/project-list-context';
import { useStorage } from '@/contexts/storage-context';
import { useInvitationLanding, type InvitationLandingState } from '@/hooks/use-invitation-landing';
import {
  CLAIMING_MESSAGE,
  claimedElsewhereMessage,
  claimedLocalHint,
  describeClaimFailure,
} from '@/lib/claim-wording';
import { GoogleLogo } from '@/components/icons/google-logo';
import { MicrosoftLogo } from '@/components/icons/microsoft-logo';

type Visible = Exclude<InvitationLandingState, { kind: 'idle' }>;

/**
 * What the banner shows. 'pre_auth' with a signed-in user is shown as
 * 'claiming' (WI-3 ruling R10): the claim fires before setUser, and the hook's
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

const SIGN_IN_BUTTON =
  'flex items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';

/** The invited state: the Google and Microsoft sign-in buttons, or why there are none. */
function Invited({ firebaseAvailable }: { firebaseAvailable: boolean }) {
  const { signInWithGoogle, signInWithMicrosoft } = useAuth();
  const [busy, setBusy] = useState<'google' | 'microsoft' | null>(null);

  const handleSignIn = async (provider: 'google' | 'microsoft') => {
    setBusy(provider);
    try {
      if (provider === 'google') await signInWithGoogle();
      else await signInWithMicrosoft();
      // useInvitationLanding moves to 'claiming' once the user is set, then
      // to the claim's outcome. If sign-in failed, the sessionStorage token
      // stays put so a retry still works.
    } catch {
      // AuthContext surfaces sign-in errors via signInError; nothing
      // to do here.
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="font-medium">
        You&rsquo;ve been invited to a SPERT CFD project.
      </div>
      {firebaseAvailable ? (
        <>
          <div className="mt-0.5 text-xs">
            Sign in with the email address that received this
            invitation to accept.
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                void handleSignIn('google');
              }}
              disabled={busy !== null}
              className={SIGN_IN_BUTTON}
            >
              <GoogleLogo />
              {busy === 'google' ? 'Signing in…' : 'Sign in with Google'}
            </button>
            <button
              type="button"
              onClick={() => {
                void handleSignIn('microsoft');
              }}
              disabled={busy !== null}
              className={SIGN_IN_BUTTON}
            >
              <MicrosoftLogo />
              {busy === 'microsoft' ? 'Signing in…' : 'Sign in with Microsoft'}
            </button>
          </div>
        </>
      ) : (
        <div className="mt-0.5 text-xs">
          Cloud sign-in is unavailable in this build.
        </div>
      )}
    </>
  );
}

function content(
  shown: Shown,
  state: Visible,
  opts: { firebaseAvailable: boolean; localMode: boolean },
): ReactNode {
  switch (shown) {
    case 'invited':
      return <Invited firebaseAvailable={opts.firebaseAvailable} />;
    case 'claiming':
      return <div>{CLAIMING_MESSAGE}</div>;
    case 'claimed': {
      // R9 makes every claimed row's name non-blank ("Untitled"), so the
      // pre-v0.25.3 fallback "a shared project" can no longer be reached and
      // is gone.
      const names = state.kind === 'claimed' ? state.modelNames : [];
      return (
        <>
          <div>
            You&rsquo;ve been added to <span className="font-medium">{names.join(', ')}</span>.
          </div>
          {opts.localMode && <div className="mt-0.5">{claimedLocalHint(names.length)}</div>}
        </>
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
 *   claimed            — `--success`, "You've been added to …", and in local mode where to see it (R13)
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
  // Read the local project count here (not inside the hook) so
  // useInvitationLanding stays decoupled from project-list context.
  // The hook gates its cloud-mode auto-flip on this value to prevent
  // local-data-disappears UX when an invite-link click flips storage
  // mode (Lessons 7, 28, 53).
  const { projects } = useProjectList();
  const { state, dismiss } = useInvitationLanding({
    localProjectCount: projects.length,
  });
  const { user, firebaseAvailable } = useAuth();
  const { driver } = useStorage();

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
        {content(shown, state, { firebaseAvailable, localMode: driver.mode === 'local' })}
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
