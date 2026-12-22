// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useState, type ReactNode } from 'react';
import { useSession } from '@/contexts/auth-context';
import { isCounted } from '@/lib/account/candidates';
import { dismissCounted, reviewCandidates } from '@/lib/account/offer';
import { forgetMovedLine, readMovedLine } from '@/lib/account/records';
import { patchSession, type Session } from '@/lib/account/store';
import { CFD_WORDS } from '@/lib/account/words';
import { formatDate } from '@/lib/dates';
import {
  DONT_SHOW_AGAIN, GOT_IT, REVIEW, UNSENT_KEPT_ADDENDUM, UNSENT_LOST_ADDENDUM, candidatesText, movedLine,
  signedOutElsewhereNotice, termsSignOutNotice,
} from '@/lib/spert-account';

function Notice({ look, onGotIt, children }: { look: 'info' | 'caution'; onGotIt: () => void; children: ReactNode }) {
  return (
    <div role="status" className={`sf-notice sf-notice--${look}`}>
      <p className="flex-1">{children}</p>
      <button type="button" className="sf-notice-dismiss" onClick={onGotIt}>{GOT_IT}</button>
    </div>
  );
}

const HOW: Record<NonNullable<Session['notice']>['kind'], string> = {
  terms: termsSignOutNotice(CFD_WORDS),
  elsewhere: signedOutElsewhereNotice(CFD_WORDS),
  choice: '',
};

/** How the last session ended, when the person did not end it here, or when something could not be kept. */
export function SessionEndNotice() {
  const { status, notice } = useSession();
  if (status !== 'signedOut' || !notice) return null;
  const lines = [HOW[notice.kind], notice.kept && UNSENT_KEPT_ADDENDUM, notice.lost && UNSENT_LOST_ADDENDUM];
  return (
    <Notice look="caution" onGotIt={() => patchSession({ notice: null })}>{lines.filter(Boolean).join(' ')}</Notice>
  );
}

/** Signed in: a save was given up, or a collaborator's newer value stayed in place of a change made here. */
export function SaveLostNotice() {
  const { saveLost } = useSession();
  if (!saveLost) return null;
  return <Notice look="caution" onGotIt={() => patchSession({ saveLost: false })}>{UNSENT_LOST_ADDENDUM}</Notice>;
}

/** Signed out, after a move took projects out of this browser. It names no project and no account. */
export function MovedLineNotice() {
  const { status } = useSession();
  const [, setGone] = useState(0);
  const line = status === 'signedOut' ? readMovedLine() : null;
  if (!line) return null;
  const gotIt = () => { forgetMovedLine(); setGone((n) => n + 1); };
  return <Notice look="info" onGotIt={gotIt}>{movedLine(line.n, formatDate(line.at), CFD_WORDS)}</Notice>;
}

/** Signed in, on Projects: this browser has projects the account does not. */
export function CandidatesNotice() {
  const { candidates } = useSession();
  const n = candidates.filter(isCounted).length;
  if (n === 0) return null;
  return (
    <div role="status" className="sf-notice sf-notice--info">
      <p className="flex-1">{candidatesText(n, CFD_WORDS)}</p>
      <div className="flex flex-none flex-wrap gap-2">
        <button type="button" className="sf-notice-dismiss" onClick={reviewCandidates}>{REVIEW}</button>
        <button type="button" className="sf-notice-dismiss" onClick={dismissCounted}>{DONT_SHOW_AGAIN}</button>
      </div>
    </div>
  );
}
