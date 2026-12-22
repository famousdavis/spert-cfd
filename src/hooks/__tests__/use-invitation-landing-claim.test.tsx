// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.25.3 (WI-3): the landing hook's six states. The claim fires BEFORE setUser, so its answer can arrive while the
// hook is still 'pre_auth': both answers are gated on the invite key, never the state (R1), and sign-in moves only
// 'pre_auth'. The 30 s timer runs from 'claiming' only (R17): 'pre_auth' keeps its key however long sign-in takes.
// An ending during 'claiming' returns to 'idle' and leaves the key: the session clears it, at a choice (v0.27.0). A keyed mount with a user already signed in
// stays 'idle' (R18). The hook with useAuth and the App Router mocked.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const h = vi.hoisted(() => {
  const state = {
    user: null as null | { uid: string },
    restoring: false,
    params: new URLSearchParams(),
    router: { replace: () => { state.params = new URLSearchParams(); } },
  };
  return state;
});
vi.mock('next/navigation', () => ({
  useRouter: () => h.router,
  usePathname: () => '/',
  useSearchParams: () => h.params,
}));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: h.user, status: h.restoring ? 'restoring' : h.user ? 'signedIn' : 'signedOut' }) }));

import { useInvitationLanding } from '../use-invitation-landing';
import { SESSION_KEY } from '@/lib/invite-capture';
import { INVITE_CLAIM_SETTLED_EVENT } from '@/lib/invite-claim-event';

const key = () => sessionStorage.getItem(SESSION_KEY);

/** Opens the app from an invite link, signed out. */
function openLink() {
  window.history.replaceState(null, '', '/?invite=tok-1');
  h.params = new URLSearchParams('invite=tok-1');
  const view = renderHook(() => useInvitationLanding());
  window.history.replaceState(null, '', '/');
  return view;
}
type View = ReturnType<typeof openLink>;

function signIn(view: View) {
  act(() => { h.user = { uid: 'u1' }; view.rerender(); });
}
function signOut(view: View) {
  act(() => { h.user = null; view.rerender(); });
}
function settle(detail: unknown) {
  act(() => { window.dispatchEvent(new CustomEvent(INVITE_CLAIM_SETTLED_EVENT, { detail })); });
}
function rows(claimed: Array<{ appId: string; modelId: string; modelName?: string }>) {
  act(() => { window.dispatchEvent(new CustomEvent('spert:models-changed', { detail: { claimed } })); });
}
function wait(ms: number) {
  act(() => { vi.advanceTimersByTime(ms); });
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
  h.user = null;
  h.restoring = false;
  h.params = new URLSearchParams();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('signed out: the invited state keeps its key (R17)', () => {
  it('pre_auth holds the key after 60 s with no sign-in; no timer runs from landing', () => {
    const view = openLink();
    expect(view.result.current.state).toEqual({ kind: 'pre_auth', tokenId: 'tok-1' });
    wait(60_000);
    expect(view.result.current.state).toEqual({ kind: 'pre_auth', tokenId: 'tok-1' });
    expect(key()).toBe('tok-1');
  });

  it('a sign-in 45 s after landing still reaches claiming, then the claim\'s answer', () => {
    const view = openLink();
    wait(45_000);
    signIn(view);
    expect(view.result.current.state).toEqual({ kind: 'claiming', tokenId: 'tok-1' });
    rows([{ appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' }]);
    expect(view.result.current.state).toEqual({ kind: 'claimed', modelNames: ['Team board'] });
  });
});

describe('after sign-in: claiming, then one outcome', () => {
  it('sign-in moves pre_auth to claiming, keeping the key', () => {
    const view = openLink();
    signIn(view);
    expect(view.result.current.state).toEqual({ kind: 'claiming', tokenId: 'tok-1' });
    expect(key()).toBe('tok-1');
  });

  it('no answer: failed with no detail (the timeout wording) 30 s after claiming began, and the key consumed', () => {
    const view = openLink();
    signIn(view);
    wait(29_900);
    expect(view.result.current.state.kind).toBe('claiming');
    wait(200);
    expect(view.result.current.state).toEqual({ kind: 'failed', settled: null });
    expect(key()).toBeNull();
  });

  it('an answer cancels the timer', () => {
    const view = openLink();
    signIn(view);
    settle({ outcome: 'none', email: 'student@ufl.edu' });
    expect(view.result.current.state).toEqual({ kind: 'failed', settled: { outcome: 'none', email: 'student@ufl.edu' } });
    wait(31_000);
    expect(view.result.current.state).toEqual({ kind: 'failed', settled: { outcome: 'none', email: 'student@ufl.edu' } });
  });

  it('each refusal reaches failed with its own detail, and consumes the key', () => {
    const view = openLink();
    signIn(view);
    settle({ outcome: 'error', code: 'functions/unauthenticated' });
    expect(view.result.current.state).toEqual({ kind: 'failed', settled: { outcome: 'error', code: 'functions/unauthenticated' } });
    expect(key()).toBeNull();
  });

  it('rows only for another app: claimed_elsewhere', () => {
    const view = openLink();
    signIn(view);
    rows([{ appId: 'spertstorymap', modelId: 's1', modelName: 'Map' }]);
    expect(view.result.current.state).toEqual({ kind: 'claimed_elsewhere', apps: ['SPERT Story Map'] });
    expect(key()).toBeNull();
  });

  it('R9: a row for this app with no name is claimed as "Untitled", not timed out 30 s later', () => {
    const view = openLink();
    signIn(view);
    rows([{ appId: 'spertcfd', modelId: 'p1' }]);
    wait(31_000);
    expect(view.result.current.state).toEqual({ kind: 'claimed', modelNames: ['Untitled'] });
  });
});

describe('the ordering trap: the answer can arrive before the user is set', () => {
  it('settled while still pre_auth reaches failed, and sign-in does not overwrite it', () => {
    const view = openLink();
    settle({ outcome: 'error', code: 'functions/internal' });
    expect(view.result.current.state).toEqual({ kind: 'failed', settled: { outcome: 'error', code: 'functions/internal' } });
    signIn(view);
    expect(view.result.current.state).toEqual({ kind: 'failed', settled: { outcome: 'error', code: 'functions/internal' } });
    wait(31_000);
    expect(view.result.current.state.kind).toBe('failed');
  });

  it('rows while still pre_auth reach claimed, and sign-in does not overwrite it', () => {
    const view = openLink();
    rows([{ appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' }]);
    signIn(view);
    expect(view.result.current.state).toEqual({ kind: 'claimed', modelNames: ['Team board'] });
  });
});

describe('the session ends during claiming (v0.27.0)', () => {
  it('signed out by choice: the session cleared the key first, so idle, and the next person is told nothing', () => {
    const view = openLink();
    signIn(view);
    sessionStorage.removeItem(SESSION_KEY);
    signOut(view);
    expect(view.result.current.state).toEqual({ kind: 'idle' });
    wait(31_000);
    expect(view.result.current.state).toEqual({ kind: 'idle' });
  });

  it('any other ending: the key stays, and so the invitation comes back', () => {
    const view = openLink();
    signIn(view);
    signOut(view);
    expect(key()).toBe('tok-1');
    expect(view.result.current.state).toEqual({ kind: 'pre_auth', tokenId: 'tok-1' });
  });
});

describe('another person, with nobody signed in seen between (v0.27.0)', () => {
  it('what was said to the first one is gone', () => {
    const view = openLink();
    signIn(view);
    rows([{ appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' }]);
    expect(view.result.current.state.kind).toBe('claimed');
    act(() => { h.user = { uid: 'other' }; view.rerender(); });
    expect(view.result.current.state).toEqual({ kind: 'idle' });
  });
});

describe('while a session is being restored (v0.27.0)', () => {
  it('nothing shows: whether anybody is signed in is not known; then the invitation does', () => {
    h.restoring = true;
    const view = openLink();
    expect(view.result.current.state).toEqual({ kind: 'idle' });
    act(() => { h.restoring = false; view.rerender(); });
    expect(view.result.current.state).toEqual({ kind: 'pre_auth', tokenId: 'tok-1' });
  });
});

describe('without the invite key (R1)', () => {
  it('a sign-in with no link: neither answer shows anything', () => {
    const view = renderHook(() => useInvitationLanding());
    signIn(view);
    settle({ outcome: 'none', email: 'a@b.c' });
    rows([{ appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' }]);
    expect(view.result.current.state).toEqual({ kind: 'idle' });
  });
});

describe('a keyed mount with a user already signed in (R18)', () => {
  it('stays idle, starts no timer, and a late answer still files because the key gates it', () => {
    h.user = { uid: 'u1' };
    const view = openLink();
    expect(view.result.current.state).toEqual({ kind: 'idle' });
    wait(31_000);
    expect(view.result.current.state).toEqual({ kind: 'idle' });
    expect(key()).toBe('tok-1');
    settle({ outcome: 'none', email: 'a@b.c' });
    expect(view.result.current.state).toEqual({ kind: 'failed', settled: { outcome: 'none', email: 'a@b.c' } });
  });
});

describe('dismiss', () => {
  it('consumes the key and returns to idle', () => {
    const view = openLink();
    act(() => view.result.current.dismiss());
    expect(view.result.current.state).toEqual({ kind: 'idle' });
    expect(key()).toBeNull();
  });
});
