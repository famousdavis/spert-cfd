// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useState, type ReactNode } from 'react';
import { useSession } from '@/contexts/auth-context';
import type { Candidate } from '@/lib/account/candidates';
import { closeOffer, closeResult, moveTicked } from '@/lib/account/offer';
import type { MoveResult } from '@/lib/account/store';
import { CFD_WORDS, onlyShownHereText, prefsLeftText, unmarkedCopyText } from '@/lib/account/words';
import { formatDate, formatDateTime } from '@/lib/dates';
import {
  CLOSE, KEEP_A_COPY, KEEP_A_COPY_NOTE, MAY_ALREADY_BE_IN_ACCOUNT, MOVING, NOT_NOW, SELECT_ALL, accountFullName,
  couldNotMoveText, createdOn, firstVisitText, fromSharedItem, lastEdited, moveButton, movedText, unsentChangesTo,
  uploadText, uploadTitle,
} from '@/lib/spert-account';
import { AccountModal, PRIMARY_BUTTON, SECONDARY_BUTTON, SMALL_TEXT } from './account-modal';
import { Segments } from './segments';

const Note = ({ children }: { children: ReactNode }) => <span className={`block ${SMALL_TEXT}`}>{children}</span>;

/** A hold says the time too: two tabs that closed on one project leave two rows of one name. */
function when({ kind, createdAt, updatedAt }: Candidate): string {
  if (!updatedAt) return createdOn(formatDate(createdAt));
  return lastEdited(kind === 'held' ? formatDateTime(updatedAt) : formatDate(updatedAt));
}

function Choose({ email, candidates, firstVisit, moving }: {
  email: string; candidates: Candidate[]; firstVisit: boolean; moving: boolean;
}) {
  const [ticked, setTicked] = useState<readonly string[]>([]);
  // Of the rows shown now: one can leave the list while the dialog is open.
  const chosen = candidates.filter((c) => ticked.includes(c.id)).map((c) => c.id);
  return (
    <>
      {firstVisit && <p><Segments value={firstVisitText(CFD_WORDS)} /></p>}
      <p>{uploadText(email, CFD_WORDS, false)}</p>
      <label className="flex items-center gap-2 font-medium">
        <input
          name="moveSelectAll"
          type="checkbox"
          disabled={moving}
          checked={candidates.length > 0 && chosen.length === candidates.length}
          onChange={(e) => setTicked(e.target.checked ? candidates.map((c) => c.id) : [])}
        />
        {SELECT_ALL}
      </label>
      <ul className="min-h-0 divide-y divide-gray-100 overflow-y-auto rounded-md border border-gray-200 dark:divide-gray-700 dark:border-gray-600">
        {candidates.map((c) => (
          <li key={c.id}>
            <label className="flex items-start gap-2 px-3 py-2">
              <input
                name="moveProject"
                type="checkbox"
                disabled={moving}
                checked={chosen.includes(c.id)}
                onChange={(e) => setTicked((t) => (e.target.checked ? [...t, c.id] : t.filter((id) => id !== c.id)))}
                className="mt-1"
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {c.kind === 'held' ? unsentChangesTo(c.name) : c.name}
                <Note>{when(c)}</Note>
                {c.shared && <Note>{fromSharedItem(CFD_WORDS)}</Note>}
                {c.may && <Note>{MAY_ALREADY_BE_IN_ACCOUNT}</Note>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={closeOffer} disabled={moving} className={SECONDARY_BUTTON}>{NOT_NOW}</button>
        <button
          type="button"
          onClick={() => void moveTicked(chosen)}
          disabled={moving || chosen.length === 0}
          className={PRIMARY_BUTTON}
        >
          {moving ? MOVING : moveButton(chosen.length, CFD_WORDS)}
        </button>
      </div>
    </>
  );
}

function Result({ email, result, keep, onKeep, onClose }: {
  email: string; result: MoveResult; keep: boolean; onKeep: (on: boolean) => void; onClose: () => void;
}) {
  const { moved, failed, noRoom, unmarked } = result;
  const ofThisBrowser = moved.filter((m) => !m.held).length;
  return (
    <>
      {moved.length > 0 && <p role="status">{movedText(moved.length, email, CFD_WORDS)}</p>}
      {ofThisBrowser > 0 && (
        <label className="flex items-start gap-2">
          <input name="keepCopy" type="checkbox" checked={keep} onChange={(e) => onKeep(e.target.checked)} className="mt-0.5" />
          <span>
            {KEEP_A_COPY}
            <Note>{KEEP_A_COPY_NOTE}</Note>
            {ofThisBrowser < moved.length && <Note>{onlyShownHereText(ofThisBrowser)}</Note>}
          </span>
        </label>
      )}
      {noRoom > 0 && <p>{prefsLeftText(noRoom)}</p>}
      {failed.length > 0 && (
        <div role="status">
          <p>{couldNotMoveText(failed.length, CFD_WORDS)}</p>
          <ul className="mt-1 list-disc pl-5 [overflow-wrap:anywhere]">
            {failed.map((f, i) => <li key={i}>{f.name}: {f.reason}</li>)}
          </ul>
        </div>
      )}
      {unmarked > 0 && <p role="status">{unmarkedCopyText(unmarked)}</p>}
      <button type="button" onClick={onClose} className={`${PRIMARY_BUTTON} self-end`}>{CLOSE}</button>
    </>
  );
}

/** Moving this browser's projects into the account (v0.27.0): the ticks, none set at first; then what moved, and what did not. */
export function UploadDialog() {
  const { user, candidates, offer } = useSession();
  // The result whose Keep box is ticked: ×, Escape and the backdrop close as Close does, and each new result starts unticked.
  const [keptFor, setKeptFor] = useState<MoveResult | null>(null);
  if (!user || !offer.open) return null;
  const { result, moving, firstVisit } = offer;
  const keep = result !== null && keptFor === result;
  const close = () => { if (result) void closeResult(keep); else closeOffer(); };
  const email = user.email ?? accountFullName(user.displayName, null);
  return (
    <AccountModal title={uploadTitle(CFD_WORDS)} onClose={close} busy={moving}>
      {result
        ? <Result email={email} result={result} keep={keep} onKeep={(on) => setKeptFor(on ? result : null)} onClose={close} />
        : <Choose email={email} candidates={candidates} firstVisit={firstVisit} moving={moving} />}
    </AccountModal>
  );
}
