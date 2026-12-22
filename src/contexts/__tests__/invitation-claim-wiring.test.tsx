// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom
//
// v0.25.3 (WI-3), conditions 9 and 16: the REAL AuthProvider, StorageProvider, ProjectListProvider, invitation banner,
// landing hook and claim module, with only the Firebase SDK seams, the callable and the App Router mocked. The banner
// sits behind the project list's `isLoaded`, as AppShell's notices do, so the startup `null` auth event's data reset
// (which sets `isLoaded` false and remounts the banner, measured in production in the WI-3 pre-flight) happens here
// too. `functions` is NOT null (contract note 15: a null one stops the claim before the callable).
//
// A first-time Microsoft invitee: lands signed out from the invite link, Firebase fires `null` first, then the user,
// whom Firebase marks emailVerified: false. The claim must be called, and its answer must reach the banner.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { Suspense, type ReactNode } from 'react';
import type { Project } from '@/types';

type Data = Record<string, unknown>;
type Ref = { path: string; id: string; col: string };
type AuthListener = (u: unknown) => Promise<void> | void;

const h = vi.hoisted(() => {
  const state = {
    params: new URLSearchParams(),
    router: { replace: () => { state.params = new URLSearchParams(); } },
    call: (() => Promise.resolve({ claimed: [] })) as () => Promise<unknown>,
    calls: 0,
  };
  return state;
});

// ── firebase/auth: one listener ───────────────────────────────────────────────
let authListener: AuthListener | null = null;
vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth: unknown, cb: AuthListener) => {
    authListener = cb;
    return () => {
      if (authListener === cb) authListener = null;
    };
  },
  signOut: async () => {},
  signInWithPopup: async () => {},
}));

// ── firebase/firestore: an empty server (as sign-out-keeps-local.test.tsx's, at 94af668) ─────────────────────────
const snapOf = (ref: Ref, data: Data | undefined) => ({
  id: ref.id,
  exists: () => data !== undefined,
  data: () => data,
  metadata: { hasPendingWrites: false },
});
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, col: string, id: string): Ref => ({ path: `${col}/${id}`, id, col }),
  collection: (_db: unknown, col: string) => ({ col }),
  where: (field: string) => ({ field }),
  query: (c: { col: string }, w: { field: string }) => ({ _query: true, col: c.col, uid: w.field.split('.')[1] }),
  arrayUnion: (...v: unknown[]) => ({ _arrayUnion: v }),
  arrayRemove: (...v: unknown[]) => ({ _arrayRemove: v }),
  deleteField: () => ({ _deleteField: true }),
  serverTimestamp: () => ({ _serverTimestamp: true }),
  runTransaction: () => { throw new Error('no save, role change or Leave here'); },
  deleteDoc: async () => {},
  getDoc: async (ref: Ref) => snapOf(ref, undefined),
  getDocFromCache: async () => {
    throw Object.assign(new Error('Failed to get document from cache.'), { code: 'unavailable' });
  },
  getDocs: async () => ({ forEach: () => {} }),
  setDoc: async () => {},
  onSnapshot: () => () => {},
}));

vi.mock('@/lib/firebase', () => ({
  auth: {},
  db: {},
  isFirebaseConfigured: true,
  googleProvider: {},
  microsoftProvider: {},
  functions: {},
}));
vi.mock('@/lib/callables', () => ({
  callClaimPendingInvitations: () => {
    h.calls++;
    return h.call();
  },
  callSendInvitationEmail: async () => ({}),
  callRevokeInvite: async () => ({}),
  callResendInvite: async () => ({}),
}));
vi.mock('@/lib/profile-writes', () => ({ writeUserProfile: () => {} }));
vi.mock('next/navigation', () => ({
  useRouter: () => h.router,
  usePathname: () => '/',
  useSearchParams: () => h.params,
}));

// ── Import after mocks ────────────────────────────────────────────────────────
import { AuthProvider } from '../auth-context';
import { StorageProvider } from '../storage-context';
import { ProjectListProvider, useProjectList } from '../project-list-context';
import { InvitationBanner } from '@/components/invitation-banner';
import { createLocalStorageDriver } from '@/lib/local-storage-driver';
import { SESSION_KEY } from '@/lib/invite-capture';
import { LS_STORAGE_MODE, LS_TOS_ACCEPTED_VERSION, TOS_VERSION } from '@/lib/constants';

/** AppShell's gate: the notices render only once the list is loaded. */
function Notices() {
  const { isLoaded } = useProjectList();
  if (!isLoaded) return null;
  return (
    <Suspense fallback={null}>
      <InvitationBanner />
    </Suspense>
  );
}
function App({ children }: { children?: ReactNode }) {
  return (
    <AuthProvider>
      <StorageProvider>
        <ProjectListProvider>
          <Notices />
          {children}
        </ProjectListProvider>
      </StorageProvider>
    </AuthProvider>
  );
}

/** The fields of firebase/auth's `User` the provider and the claim read, as Firebase gives a Microsoft work sign-in. */
const microsoftUser = {
  uid: 'uid-student',
  email: 'student@ufl.edu',
  displayName: 'Student',
  emailVerified: false,
  providerData: [{ providerId: 'microsoft.com' }],
};
const project = (id: string, name: string): Project => ({
  id, name, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  workflow: [{ id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 }, { id: 'done', name: 'Done', color: '#22c55e', category: 'done', order: 1 }],
  snapshots: [], settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
});

async function settle() {
  for (let i = 0; i < 8; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}
async function authResolves(user: typeof microsoftUser | null) {
  await act(async () => {
    await authListener!(user);
  });
  await settle();
}
/** Opens the app from the invite link, signed out. */
async function openLink() {
  window.history.replaceState(null, '', '/?invite=tok-1');
  h.params = new URLSearchParams('invite=tok-1');
  render(<App />);
  await settle();
  window.history.replaceState(null, '', '/');
}
const banner = () => screen.queryByRole('region', { name: 'Invitation banner' });
const said = () => banner()?.querySelector('[aria-live="polite"]')?.textContent?.replace(/\s+/g, ' ').trim();
function deferred() {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  // A returning browser's cached Terms acceptance: Branch B's fast path. The startup `null` (Path 3) keeps it
  // (contract note 28: CFD clears it only on a user-initiated sign-out, and on Path 2).
  localStorage.setItem(LS_TOS_ACCEPTED_VERSION, TOS_VERSION);
  authListener = null;
  h.calls = 0;
  h.call = () => Promise.resolve({ claimed: [] });
});

describe('a Microsoft invitee, from the link to the claim (condition 16)', () => {
  it('null first: the key survives and the invited banner returns; then the unverified user is claimed for', async () => {
    await openLink();
    const before = banner();
    expect(before?.getAttribute('data-invitation-state')).toBe('invited');

    await authResolves(null);
    // The startup null's data reset unmounts the banner and a reload mounts a new one (RISK-8, measured in
    // production as about 3 ms); the key survives it, so the invited state comes back.
    expect(banner()).not.toBe(before);
    expect(banner()?.getAttribute('data-invitation-state')).toBe('invited');
    expect(sessionStorage.getItem(SESSION_KEY)).toBe('tok-1');

    const answer = deferred();
    h.call = () => answer.promise;
    await authResolves(microsoftUser);
    expect(h.calls).toBe(1);
    expect(said()).toBe('Verifying invitation…');

    await act(async () => { answer.resolve({ claimed: [{ appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' }] }); });
    await settle();
    expect(said()).toBe('You’ve been added to Team board.');
    expect(banner()?.className).toBe('sf-notice sf-notice--success');
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
    // No local projects at the link: the request for Cloud is taken at sign-in (Effect 5, unchanged), so no hint.
    expect(localStorage.getItem(LS_STORAGE_MODE)).toBe('cloud');
  });
});

describe('the real claim module drives the real hook (condition 9)', () => {
  it('no rows: failed, with R15\'s wording and the signed-in address', async () => {
    await openLink();
    await authResolves(null);
    await authResolves(microsoftUser);
    expect(h.calls).toBe(1);
    expect(banner()?.className).toBe('sf-notice sf-notice--caution');
    expect(said()).toMatch(/^No pending invitation was found for student@ufl\.edu\. If you have already accepted it/);
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull();
  });

  it('refused: failed, with the code\'s wording, never the server\'s message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    h.call = () => Promise.reject(Object.assign(new Error('INTERNAL server words'), { code: 'functions/internal' }));
    await openLink();
    await authResolves(null);
    await authResolves(microsoftUser);
    expect(said()).toMatch(/^A temporary problem stopped the invitation from being accepted\./);
    expect(said()).not.toMatch(/server words/);
  });

  it('an invitee with a local project stays local (DASH26 R26) and is told where to see the project (R13)', async () => {
    await createLocalStorageDriver().createProject(project('l1', 'My local board'));
    h.call = () => Promise.resolve({ claimed: [{ appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' }] });
    await openLink();
    await authResolves(null);
    await authResolves(microsoftUser);
    expect(localStorage.getItem(LS_STORAGE_MODE)).not.toBe('cloud');
    expect(said()).toBe('You’ve been added to Team board.Switch to Cloud Storage in Settings → Storage to view it.');
  });

  it('a sign-in with no invite link shows nothing, whatever the claim answers (R1)', async () => {
    render(<App />);
    await settle();
    await authResolves(null);
    await authResolves(microsoftUser);
    expect(h.calls).toBe(1);
    expect(banner()).toBeNull();
  });
});
