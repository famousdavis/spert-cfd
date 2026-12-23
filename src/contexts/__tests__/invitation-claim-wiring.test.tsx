// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom
//
// v0.25.3 (WI-3), conditions 9 and 16: the REAL page (session, contexts, invitation banner, landing hook) and the real
// claim module, with only the Firebase SDK, the callable and the App Router faked. `functions` is NOT null (contract
// note 15: a null one stops the claim before the callable).
//
// A first-time Microsoft invitee: lands signed out from the invite link, Firebase reports `null` first, then the user,
// whom Firebase marks emailVerified: false. The claim must be called, and its answer must reach the banner.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';
import type { User } from 'firebase/auth';

const h = vi.hoisted(() => {
  const state = {
    params: new URLSearchParams(),
    router: { push: () => {}, replace: () => { state.params = new URLSearchParams(); } },
    call: (() => Promise.resolve({ claimed: [] })) as () => Promise<unknown>,
    calls: 0,
  };
  return state;
});
vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => Object.assign((await import('@/lib/account/__tests__/fake-suite')).firebaseLib(), { functions: {} }));
vi.mock('@/lib/callables', () => ({
  callClaimPendingInvitations: () => {
    h.calls++;
    return h.call();
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => h.router, usePathname: () => '/', useSearchParams: () => h.params }));

import { newWorld, world } from '@/lib/account/__tests__/fake-suite';
import { loadApp, pageSettles, tiles } from '@/lib/account/__tests__/load-app';
import { aProject, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';
import { SESSION_KEY } from '@/lib/invite-capture';
import { LS_TOS_ACCEPTED_VERSION, TOS_VERSION } from '@/lib/constants';

/** The fields of firebase/auth's `User` the session and the claim read, as Firebase gives a Microsoft work sign-in. */
const microsoftUser = {
  uid: 'uid-student',
  email: 'student@ufl.edu',
  displayName: 'Student',
  photoURL: null,
  emailVerified: false,
  providerData: [{ providerId: 'microsoft.com' }],
} as unknown as User;

/** Opens the app from the invite link, signed out: auth's first report is a null. */
async function openLink() {
  window.history.replaceState(null, '', '/?invite=tok-1');
  h.params = new URLSearchParams('invite=tok-1');
  await loadApp();
  window.history.replaceState(null, '', '/');
}
async function signsIn(user = microsoftUser) {
  localStorage.setItem(LS_TOS_ACCEPTED_VERSION, TOS_VERSION); // agreed to in the page, before the window opens
  act(() => world().report(user));
  await pageSettles();
}
const banner = () => screen.queryByRole('region', { name: 'Invitation banner' });
const said = () => banner()?.querySelector('[aria-live="polite"]')?.textContent?.replace(/\s+/g, ' ').trim();
function deferred() {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  newWorld();
  h.calls = 0;
  h.params = new URLSearchParams();
  h.call = () => Promise.resolve({ claimed: [] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('a Microsoft invitee, from the link to the claim (condition 16)', () => {
  it('null first: the key and the invited banner stay; then the unverified user is claimed for, and the project shows', async () => {
    await openLink();
    expect(banner()?.getAttribute('data-invitation-state')).toBe('invited');
    expect(sessionStorage.getItem(SESSION_KEY)).toBe('tok-1');

    const answer = deferred();
    h.call = () => answer.promise;
    await signsIn();
    expect(h.calls).toBe(1);
    expect(said()).toBe('Verifying invitation…');

    putInAccount('uid-owner', aProject('p1', 'Team board'), { members: { 'uid-owner': 'owner', 'uid-student': 'editor' } });
    act(() => world().tell());
    await act(async () => { answer.resolve({ claimed: [{ appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' }] }); });
    await pageSettles();
    expect(said()).toBe('You’ve been added to Team board.');
    expect(banner()?.className).toBe('sf-notice sf-notice--success');
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
    expect(tiles()).toEqual(['Team board (Shared)']);
  });
});

describe('the real claim module drives the real hook (condition 9)', () => {
  it('no rows: failed, with R15\'s wording and the signed-in address', async () => {
    await openLink();
    await signsIn();
    expect(h.calls).toBe(1);
    expect(banner()?.className).toBe('sf-notice sf-notice--caution');
    expect(said()).toMatch(/^No pending invitation was found for student@ufl\.edu\. If you have already accepted it/);
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('refused: failed, with the code\'s wording, never the server\'s message', async () => {
    h.call = () => Promise.reject(Object.assign(new Error('INTERNAL server words'), { code: 'functions/internal' }));
    await openLink();
    await signsIn();
    expect(said()).toMatch(/^A temporary problem stopped the invitation from being accepted\./);
    expect(said()).not.toMatch(/server words/);
  });

  it('an invitee with a project in this browser sees the account, the project they were added to with it (v0.27.0)', async () => {
    putInBrowser(aProject('l1', 'My local board'));
    h.call = async () => {
      putInAccount('uid-owner', aProject('p1', 'Team board'), { members: { 'uid-owner': 'owner', 'uid-student': 'editor' } });
      return { claimed: [{ appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' }] };
    };
    await openLink();
    expect(tiles()).toEqual(['My local board']);
    await signsIn();
    expect(said()).toBe('You’ve been added to Team board.');
    expect(tiles()).toEqual(['Team board (Shared)']);
  });

  it('a sign-in with no invite link shows nothing, whatever the claim answers (R1)', async () => {
    await loadApp();
    await signsIn();
    expect(h.calls).toBe(1);
    expect(banner()).toBeNull();
  });
});
