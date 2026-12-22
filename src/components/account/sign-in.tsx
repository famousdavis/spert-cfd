// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useState } from 'react';
import { useAuth, useSession } from '@/contexts/auth-context';
import { signIn } from '@/lib/account/session';
import { acceptanceCurrent, storeAcceptance } from '@/lib/account/terms';
import { CFD_WORDS } from '@/lib/account/words';
import {
  NO_FIREBASE_TEXT, SIGNING_IN, SIGN_IN_WITH_GOOGLE, SIGN_IN_WITH_MICROSOFT, TERMS_ACCEPT, TERMS_CANCEL, TERMS_CHECKBOX,
  TERMS_TITLE, signInErrorMessage, termsSentence, type Provider,
} from '@/lib/spert-account';
import { GoogleLogo } from '../icons/google-logo';
import { MicrosoftLogo } from '../icons/microsoft-logo';
import { AccountModal, PRIMARY_BUTTON, SECONDARY_BUTTON } from './account-modal';
import { Segments } from './segments';

/** Starting a sign-in: the same in the Account dialog and the invitation banner. The Terms come first, when they are not agreed. */
function useSignIn() {
  const [termsFor, setTermsFor] = useState<Provider | null>(null);
  return {
    termsFor,
    start: (provider: Provider) => {
      if (acceptanceCurrent()) void signIn(provider);
      else setTermsFor(provider);
    },
    accept: () => {
      if (!termsFor) return;
      storeAcceptance();
      setTermsFor(null);
      void signIn(termsFor);
    },
    cancel: () => setTermsFor(null),
  };
}

/** Why the last sign-in did not go through, or null when there is nothing to say. */
export function SignInError() {
  const { signInFailure } = useSession();
  const message = signInFailure && signInErrorMessage(signInFailure.code, signInFailure.provider, CFD_WORDS);
  if (!message) return null;
  return <p role="alert" className="text-red-700 dark:text-red-300"><Segments value={message} /></p>;
}

function TermsDialog({ onAccept, onCancel }: { onAccept: () => void; onCancel: () => void }) {
  const [agreed, setAgreed] = useState(false);
  return (
    <AccountModal title={TERMS_TITLE} onClose={onCancel} returnFocus>
      <p><Segments value={termsSentence(CFD_WORDS)} /></p>
      <label className="flex items-start gap-2">
        <input
          name="tosAccept"
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="mt-0.5"
        />
        <span>{TERMS_CHECKBOX}</span>
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={SECONDARY_BUTTON}>{TERMS_CANCEL}</button>
        <button type="button" onClick={onAccept} disabled={!agreed} className={PRIMARY_BUTTON}>{TERMS_ACCEPT}</button>
      </div>
    </AccountModal>
  );
}

const PROVIDERS = [
  { provider: 'google', label: SIGN_IN_WITH_GOOGLE, Logo: GoogleLogo },
  { provider: 'microsoft', label: SIGN_IN_WITH_MICROSOFT, Logo: MicrosoftLogo },
] as const;

/** The two buttons, the line for a build with no sign-in, the error under them, and the Terms dialog they open. */
export function SignInChoices({ note }: { note?: string }) {
  const { firebaseAvailable } = useAuth();
  const { signingIn } = useSession();
  const { termsFor, start, accept, cancel } = useSignIn();
  return (
    <>
      <div className="flex max-w-lg flex-wrap gap-2">
        {PROVIDERS.map(({ provider, label, Logo }) => (
          <button
            key={provider}
            type="button"
            onClick={() => start(provider)}
            disabled={!firebaseAvailable || signingIn !== null}
            className={`${PRIMARY_BUTTON} min-w-[13rem] flex-1 py-2`}
          >
            <Logo />
            {signingIn === provider ? SIGNING_IN : label}
          </button>
        ))}
      </div>
      {note && <p className="text-xs text-gray-500 dark:text-gray-400">{note}</p>}
      {!firebaseAvailable && <p>{NO_FIREBASE_TEXT}</p>}
      <SignInError />
      {termsFor && <TermsDialog onAccept={accept} onCancel={cancel} />}
    </>
  );
}
