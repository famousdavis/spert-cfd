// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { captureInviteTokenFromUrl } from '@/lib/invite-capture';
import { startSession } from '@/lib/account/session';
import { getServerSession, getSession, subscribeSession, type Session } from '@/lib/account/store';

/** The account session, as `lib/account` has it now. */
export const useSession = (): Session => useSyncExternalStore(subscribeSession, getSession, getServerSession);

export interface AuthValue {
  /** Null while the session is being restored, too. */
  user: User | null;
  status: Session['status'];
  /** False in a build with no Firebase. */
  firebaseAvailable: boolean;
}

export function useAuth(): AuthValue {
  const { user, status } = useSession();
  return { user, status, firebaseAvailable: auth !== null };
}

/** Runs the account session for as long as the page lives (v0.27.0). */
export function AuthProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    // Before auth answers: a sign-in looks for the invitation this page came with.
    captureInviteTokenFromUrl();
    return startSession();
  }, []);
  return children;
}
