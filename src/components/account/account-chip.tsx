// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useAuth } from '@/contexts/auth-context';
import { patchSession } from '@/lib/account/store';
import {
  CHIP_LOCAL_ONLY, CHIP_RESTORING_TEXT, CHIP_SIGN_IN, chipAccessibleName, chipFirstName,
} from '@/lib/spert-account';

/** The lock and the cloud draw in `currentColor`: the segment's own colour. */
function CloudIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z"
        fill="currentColor"
      />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <rect x="3" y="11" width="18" height="11" rx="2" stroke="currentColor" strokeWidth="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** The person's initial, white on #0070f3 (4.55:1). */
export function Avatar({ first, large = false }: { first: string; large?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-full font-medium text-white ${large ? 'size-9 text-[15px]' : 'size-[22px] text-[11px]'}`}
      style={{ backgroundColor: '#0070f3' }}
    >
      {first.charAt(0).toUpperCase()}
    </span>
  );
}

const CHIP = { type: 'button', className: 'sf-chip', 'data-sf': 'chip', 'data-sf-account': '1' } as const;
const DOOR = { 'aria-haspopup': 'dialog', onClick: () => patchSession({ dialogOpen: true }) } as const;

/**
 * The account chip (contract §3, ACCOUNT-CONTRACT §4): one button in every state, never hidden, and it never navigates.
 * It opens the Account dialog. While a session is being restored it says so and does nothing. The frame's `.sf-chip`
 * draws it: 30 px tall, its right edge at R, the state on the left and the action on the right.
 */
export function AccountChip() {
  const { user, status } = useAuth();

  if (status === 'restoring') {
    return (
      <button {...CHIP} aria-disabled="true" aria-label={chipAccessibleName('restoring', '')}>
        <span className="sf-chip-state"><span>{CHIP_RESTORING_TEXT}</span></span>
      </button>
    );
  }
  if (user) {
    const first = chipFirstName(user.displayName, user.email);
    return (
      <button {...CHIP} {...DOOR} aria-label={chipAccessibleName('signedIn', first)}>
        <span className="sf-chip-state">
          <Avatar first={first} />
          <span className="font-medium text-gray-900 dark:text-gray-100">{first}</span>
        </span>
        <span className="sf-chip-act"><CloudIcon /></span>
      </button>
    );
  }
  return (
    <button {...CHIP} {...DOOR} aria-label={chipAccessibleName('signedOut', '')}>
      <span className="sf-chip-state"><LockIcon /><span>{CHIP_LOCAL_ONLY}</span></span>
      <span className="sf-chip-act">{CHIP_SIGN_IN}</span>
    </button>
  );
}
