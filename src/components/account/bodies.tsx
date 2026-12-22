// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useProjectList } from '@/contexts/project-list-context';
import { continueWithoutSigningIn, retryRestore } from '@/lib/account/session';
import { CFD_WORDS } from '@/lib/account/words';
import { CONTINUE_WITHOUT_SIGNING_IN, RESTORE_TIMEOUT_TEXT, TRY_AGAIN, unreachableText } from '@/lib/spert-account';
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from './account-modal';
import { Segments } from './segments';

/** Auth has not said for 8 seconds whether anyone is signed in. Until then the page says "Loading...", as for any load. */
export function RestoringBody() {
  return (
    <div role="alert" className="sf-below">
      <p>{RESTORE_TIMEOUT_TEXT}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={retryRestore} className={PRIMARY_BUTTON}>{TRY_AGAIN}</button>
        <button type="button" onClick={() => void continueWithoutSigningIn()} className={SECONDARY_BUTTON}>
          {CONTINUE_WITHOUT_SIGNING_IN}
        </button>
      </div>
    </div>
  );
}

/** In place of what the account did not give: never an empty list, or a blank tab. It is tried again by itself. */
export function UnreachableBody({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="sf-below">
      <p><Segments value={unreachableText(CFD_WORDS)} /></p>
      <button type="button" onClick={onRetry} className={`${PRIMARY_BUTTON} mt-3`}>{TRY_AGAIN}</button>
    </div>
  );
}

/** The same, for the account's list. */
export function UnreachableList() {
  return <UnreachableBody onRetry={useProjectList().retryList} />;
}
