// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useEffect, useRef } from 'react';
import type { User } from 'firebase/auth';
import { useSession } from '@/contexts/auth-context';
import { isCounted } from '@/lib/account/candidates';
import { reviewCandidates } from '@/lib/account/offer';
import { answerQuestion, signOutByChoice } from '@/lib/account/session';
import { patchSession, type Session } from '@/lib/account/store';
import { CFD_WORDS } from '@/lib/account/words';
import {
  ACCOUNT_SIGNED_IN_TITLE, ACCOUNT_SIGNED_OUT_TITLE, KEEP_AND_SIGN_OUT, MICROSOFT_NOTE, REVIEW, SIGNING_OUT, SIGN_OUT,
  SIGN_OUT_ANYWAY, STAY_SIGNED_IN, UNSENT_LOST_ADDENDUM, UNSENT_PROMPT, accountFullName, accountSavedText,
  accountSignedOutText, candidatesText, chipFirstName, signOutHint,
} from '@/lib/spert-account';
import { Avatar } from './account-chip';
import { AccountModal, LINK_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON, SMALL_TEXT } from './account-modal';
import { Segments } from './segments';
import { SignInChoices, SignInError } from './sign-in';

/** It stays until the person answers, even when everything lands meanwhile: they asked to sign out. */
function SignOutPrompt({ canKeep, lost }: NonNullable<Session['question']>) {
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => { stay.current?.focus(); }, []);
  return (
    <div role="group" aria-label={UNSENT_PROMPT} className="flex flex-col gap-2">
      <p role="alert" className="font-semibold text-gray-900 dark:text-gray-100">
        {lost ? `${UNSENT_PROMPT} ${UNSENT_LOST_ADDENDUM}` : UNSENT_PROMPT}
      </p>
      <button ref={stay} type="button" onClick={() => void answerQuestion('stay')} className={PRIMARY_BUTTON}>
        {STAY_SIGNED_IN}
      </button>
      {canKeep && (
        <button type="button" onClick={() => void answerQuestion('keep')} className={SECONDARY_BUTTON}>
          {KEEP_AND_SIGN_OUT}
        </button>
      )}
      <button type="button" onClick={() => void answerQuestion('anyway')} className={SECONDARY_BUTTON}>
        {SIGN_OUT_ANYWAY}
      </button>
    </div>
  );
}

function SignedIn({ user }: { user: User }) {
  const { signingOut, question, candidates } = useSession();
  const counted = candidates.filter(isCounted).length;
  return (
    <>
      <div className="flex items-center gap-3 rounded-lg bg-gray-50 p-3 dark:bg-gray-700/40 dark:ring-1 dark:ring-inset dark:ring-gray-700">
        <Avatar first={chipFirstName(user.displayName, user.email)} large />
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <p className="font-medium text-gray-900 dark:text-gray-100">{accountFullName(user.displayName, user.email)}</p>
          {user.email && <p className={SMALL_TEXT}>{user.email}</p>}
        </div>
      </div>
      {/* Not beside the question: what it asks about has not reached the account. */}
      {!question && <p>{accountSavedText(CFD_WORDS)}</p>}
      {candidates.length > 0 && (
        <p>
          {counted > 0 && `${candidatesText(counted, CFD_WORDS)} `}
          {/* Not into a move while a sign-out is under way: the move would be cut in the middle. */}
          <button type="button" onClick={reviewCandidates} disabled={signingOut || question !== null} className={LINK_BUTTON}>{REVIEW}</button>
        </p>
      )}
      <SignInError />
      {question ? <SignOutPrompt {...question} /> : (
        <div className="flex flex-col items-start gap-2">
          <button type="button" onClick={() => void signOutByChoice()} disabled={signingOut} className={SECONDARY_BUTTON}>
            {signingOut ? SIGNING_OUT : SIGN_OUT}
          </button>
          <p className={SMALL_TEXT}><Segments value={signOutHint(CFD_WORDS)} /></p>
        </div>
      )}
    </>
  );
}

/** The chip's one dialog (v0.27.0, in place of the Cloud Storage window). It holds no settings and no storage choice. */
export function AccountDialog() {
  const { status, user, dialogOpen, signingIn, signingOut, question } = useSession();
  if (status === 'restoring' || !(dialogOpen || question)) return null;
  const close = () => {
    if (question) void answerQuestion('stay');
    patchSession({ dialogOpen: false });
  };
  return (
    <AccountModal
      title={user ? ACCOUNT_SIGNED_IN_TITLE : ACCOUNT_SIGNED_OUT_TITLE}
      hook="account"
      onClose={close}
      busy={signingIn !== null || signingOut}
    >
      {user ? <SignedIn user={user} /> : (
        <>
          <p><Segments value={accountSignedOutText(CFD_WORDS)} /></p>
          <SignInChoices note={MICROSOFT_NOTE} />
        </>
      )}
    </AccountModal>
  );
}
