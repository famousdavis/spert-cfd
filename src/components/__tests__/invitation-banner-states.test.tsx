// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.25.3 (WI-3): the invitation banner in every state, with the hook stubbed. One notice whose variant follows the
// state (info while waiting, success for either success, caution for a failure); the root and its polite live region
// stay the same nodes from the invited state to the outcome (R8, contract note 1); 'pre_auth' with a signed-in user
// renders as 'claiming' (R10); a claim in local mode says where to see it (R13); the "×" keeps its own look.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import type { InvitationLandingState } from '@/hooks/use-invitation-landing';

const h = vi.hoisted(() => ({
  state: { kind: 'idle' } as InvitationLandingState,
  user: null as null | { uid: string },
  mode: 'cloud' as 'local' | 'cloud',
  firebaseAvailable: true,
}));
vi.mock('@/hooks/use-invitation-landing', () => ({ useInvitationLanding: () => ({ state: h.state, dismiss: vi.fn() }) }));
vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: h.user, firebaseAvailable: h.firebaseAvailable, signInWithGoogle: vi.fn(), signInWithMicrosoft: vi.fn() }),
}));
vi.mock('@/contexts/storage-context', () => ({ useStorage: () => ({ driver: { mode: h.mode } }) }));
vi.mock('@/contexts/project-list-context', () => ({ useProjectList: () => ({ projects: [] }) }));

import { InvitationBanner } from '../invitation-banner';

const root = (c: HTMLElement) => c.querySelector('[aria-label="Invitation banner"]') as HTMLElement | null;
const live = (r: HTMLElement) => r.querySelector('[aria-live="polite"]') as HTMLElement;
const words = (r: HTMLElement) => live(r).textContent?.replace(/\s+/g, ' ').trim();

beforeEach(() => {
  h.state = { kind: 'idle' };
  h.user = null;
  h.mode = 'cloud';
  h.firebaseAvailable = true;
});

function shown(state: InvitationLandingState, user: null | { uid: string } = { uid: 'u1' }) {
  h.state = state;
  h.user = user;
  const view = render(<InvitationBanner />);
  return root(view.container)!;
}

describe('each state', () => {
  it('idle renders nothing', () => {
    const view = render(<InvitationBanner />);
    expect(view.container.innerHTML).toBe('');
  });

  it('invited (pre_auth, signed out): info, with both sign-in buttons', () => {
    const r = shown({ kind: 'pre_auth', tokenId: 't' }, null);
    expect(r.className).toBe('sf-notice sf-notice--info');
    expect(r.querySelectorAll('button')).toHaveLength(3);
  });

  it('claiming: info, "Verifying invitation…", and only the ×', () => {
    const r = shown({ kind: 'claiming', tokenId: 't' });
    expect(r.className).toBe('sf-notice sf-notice--info');
    expect(words(r)).toBe('Verifying invitation…');
    expect(r.querySelectorAll('button')).toHaveLength(1);
  });

  it('claimed in cloud mode: success, the names, no hint', () => {
    const r = shown({ kind: 'claimed', modelNames: ['Team board', 'Untitled'] });
    expect(r.className).toBe('sf-notice sf-notice--success');
    expect(words(r)).toBe('You’ve been added to Team board, Untitled.');
  });

  it('claimed in local mode: the hint, singular and plural (R13)', () => {
    h.mode = 'local';
    expect(words(shown({ kind: 'claimed', modelNames: ['Team board'] }))).toBe(
      'You’ve been added to Team board.Switch to Cloud Storage in Settings → Storage to view it.',
    );
    expect(words(shown({ kind: 'claimed', modelNames: ['A', 'B'] }))).toBe(
      'You’ve been added to A, B.Switch to Cloud Storage in Settings → Storage to view them.',
    );
  });

  it('claimed_elsewhere: success, naming the other app', () => {
    const r = shown({ kind: 'claimed_elsewhere', apps: ['SPERT Story Map'] });
    expect(r.className).toBe('sf-notice sf-notice--success');
    expect(words(r)).toBe('Your invitation was accepted in SPERT Story Map, not in SPERT CFD. Open SPERT Story Map to see it.');
  });

  it('failed: caution, with the wording for no answer, no rows and a refusal', () => {
    const timeout = shown({ kind: 'failed', settled: null });
    expect(timeout.className).toBe('sf-notice sf-notice--caution');
    expect(words(timeout)).toMatch(/^We couldn't confirm your invitation\./);
    expect(words(shown({ kind: 'failed', settled: { outcome: 'none', email: 'student@ufl.edu' } }))).toMatch(
      /^No pending invitation was found for student@ufl\.edu\. If you have already accepted it/,
    );
    expect(words(shown({ kind: 'failed', settled: { outcome: 'error', code: 'functions/unavailable' } }))).toMatch(
      /^A temporary problem stopped the invitation/,
    );
  });
});

describe('one root and one live region across the states (R8, R10)', () => {
  it('pre_auth signed out → pre_auth signed in → claiming → failed: the same nodes, pre_auth signed in shown as claiming', () => {
    h.state = { kind: 'pre_auth', tokenId: 't' };
    h.user = null;
    const view = render(<InvitationBanner />);
    const first = root(view.container)!;
    const region = live(first);
    expect(first.querySelectorAll('button')).toHaveLength(3);

    h.user = { uid: 'u1' };
    view.rerender(<InvitationBanner />);
    expect(root(view.container)).toBe(first);
    expect(live(first)).toBe(region);
    expect(first.getAttribute('data-invitation-state')).toBe('claiming');
    expect(words(first)).toBe('Verifying invitation…');
    expect(first.querySelectorAll('button')).toHaveLength(1);

    h.state = { kind: 'claiming', tokenId: 't' };
    view.rerender(<InvitationBanner />);
    expect(root(view.container)).toBe(first);
    expect(live(first)).toBe(region);

    h.state = { kind: 'failed', settled: { outcome: 'none', email: null } };
    view.rerender(<InvitationBanner />);
    expect(root(view.container)).toBe(first);
    expect(live(first)).toBe(region);
    expect(first.className).toBe('sf-notice sf-notice--caution');
  });
});

describe('the ×', () => {
  it('keeps its own look in every state, never .sf-notice-dismiss', () => {
    const states: InvitationLandingState[] = [
      { kind: 'pre_auth', tokenId: 't' },
      { kind: 'claiming', tokenId: 't' },
      { kind: 'claimed', modelNames: ['A'] },
      { kind: 'claimed_elsewhere', apps: ['GanttApp'] },
      { kind: 'failed', settled: null },
    ];
    for (const s of states) {
      const r = shown(s, s.kind === 'pre_auth' ? null : { uid: 'u1' });
      const x = r.querySelector('button[aria-label="Dismiss invitation banner"]')!;
      expect(x.className, s.kind).toBe('flex-none rounded px-2 py-0.5 hover:bg-black/5 dark:hover:bg-white/10');
      expect(r.querySelectorAll('.sf-notice-dismiss'), s.kind).toHaveLength(0);
    }
  });
});
