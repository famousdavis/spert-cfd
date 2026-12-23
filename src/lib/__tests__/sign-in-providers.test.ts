// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { afterEach, expect, it, vi } from 'vitest';

vi.mock('firebase/app', () => ({ initializeApp: () => ({}), getApps: () => [] }));
vi.mock('firebase/functions', () => ({ getFunctions: () => ({}), httpsCallable: () => () => {} }));
vi.mock('firebase/firestore', () => ({ initializeFirestore: () => ({}), memoryLocalCache: () => ({}) }));
vi.mock('firebase/auth', () => {
  class Provider {
    asked: unknown;
    setCustomParameters(asked: unknown) { this.asked = asked; }
  }
  return { getAuth: () => ({}), GoogleAuthProvider: Provider, OAuthProvider: Provider };
});
afterEach(() => { vi.unstubAllEnvs(); });

it('both sign-in windows ask which account: a shared computer may still be signed in to someone else’s', async () => {
  for (const key of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID']) vi.stubEnv(`NEXT_PUBLIC_FIREBASE_${key}`, 'demo');
  const { googleProvider, microsoftProvider } = await import('../firebase');
  expect([googleProvider, microsoftProvider]).toMatchObject([{ asked: { prompt: 'select_account' } }, { asked: { prompt: 'select_account' } }]);
});
