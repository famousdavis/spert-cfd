// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// The answer to an invitation belongs to the session that asked (SPEC §9, §13.3), on the whole page: it goes at every
// ending, and one that comes after its session ended is said to nobody, and leaves the next person's own to be said.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';

const calls = vi.hoisted(() => [] as Array<{ resolve(v: unknown): void; reject(err: unknown): void }>);
vi.mock('@/lib/callables', () => ({
  callClaimPendingInvitations: () => new Promise((resolve, reject) => { calls.push({ resolve, reject }); }),
}));
vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => {
  const lib = (await import('@/lib/account/__tests__/fake-suite')).firebaseLib();
  return Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(lib), functions: { value: {}, enumerable: true } });
});
vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation);

import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { loadApp, pageSettles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, putInAccount } from '@/lib/account/__tests__/page-load';
import { SESSION_KEY } from '@/lib/invite-capture';

const banner = () => screen.queryByRole('region', { name: 'Invitation banner' });
const state = () => banner()?.getAttribute('data-invitation-state') ?? null;
const said = () => banner()?.querySelector('[aria-live="polite"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const key = () => sessionStorage.getItem(SESSION_KEY);
const enter = async (uid: string) => { accept(); act(() => world().report(person(uid))); await pageSettles(); };
const goesElsewhere = async () => { act(() => world().report(null)); await pageSettles(); };
const rows = (appId: string, modelName: string) => ({ claimed: [{ appId, modelId: 'x', modelName }] });
/** The answer to the `n`th claim this page made. */
const answer = async (n: number, how: 'resolve' | 'reject', what: unknown) => {
  await act(async () => { calls[n][how](what); });
  await pageSettles();
};

beforeEach(async () => {
  calls.length = 0;
  newWorld();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  putInAccount('u1', aProject('c1', 'Secret plan'));
  putInAccount('u2', aProject('c2', 'Of two'));
  sessionStorage.setItem(SESSION_KEY, 'tok-1');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

type App = Awaited<ReturnType<typeof loadApp>>;
const ENDINGS: Array<[string, (app: App) => Promise<void>, string]> = [
  ['signed out by choice', async (app) => { await act(() => app.signOutByChoice()); }, 'signedOut'],
  ['signed out elsewhere', goesElsewhere, 'signedOut'],
  ['the Terms not agreed to', async () => {
    localStorage.removeItem('spert_tos_accepted_version');
    act(() => world().report(person('u3')));
  }, 'signedOut'],
  ['another person', () => enter('u2'), 'signedIn'],
];
const ANSWERS: Array<[string, unknown, RegExp]> = [
  ['added here', rows('spertcfd', 'Secret plan'), /added to Secret plan/],
  ['added in another app', rows('spertscheduler', 'Secret plan'), /Scheduler/],
  ['none found', { claimed: [] }, /found for u1@example\.test/],
];

describe('an answer that is on the screen goes with its session', () => {
  it.each(ENDINGS.flatMap(([ending, end, status]) => ANSWERS.map(([what, res, words]) => [ending, what, end, status, res, words] as const)))(
    '%s, %s', async (_ending, _what, end, status, res, words) => {
      const app = await loadApp();
      await enter('u1');
      await answer(0, 'resolve', res);
      expect(said()).toMatch(words);
      await end(app);
      await pageSettles();
      expect(app.getSession().status).toBe(status);
      expect([state(), said()]).toEqual([null, '']);
    });
});

describe('an answer that comes after its session ended', () => {
  it.each([
    ['rows', 'resolve', rows('spertcfd', 'Secret plan')],
    ['none', 'resolve', { claimed: [] }],
    ['a refusal', 'reject', Object.assign(new Error('x'), { code: 'functions/internal' })],
  ] as const)('%s: not said to the next person, whose own answer then is', async (_what, how, res) => {
    await loadApp();
    await enter('u1');
    await goesElsewhere();
    await enter('u2');
    expect([calls.length, state(), key()]).toEqual([2, 'claiming', 'tok-1']);
    await answer(0, how, res);
    expect([state(), key()]).toEqual(['claiming', 'tok-1']);
    await answer(1, 'resolve', rows('spertcfd', 'For two'));
    expect(said()).toMatch(/added to For two/);
    expect(key()).toBeNull();
  });

  it('nobody is signed in: the invitation is there still, for whoever signs in', async () => {
    await loadApp();
    await enter('u1');
    await goesElsewhere();
    expect([state(), key()]).toEqual(['invited', 'tok-1']);
    await answer(0, 'resolve', { claimed: [] });
    expect([state(), key()]).toEqual(['invited', 'tok-1']);
  });

  it('at a change of person: the first one\'s wait, and its 30 s, are over', async () => {
    await loadApp();
    await enter('u1');
    vi.useFakeTimers();
    try {
      await enter('u2');
      expect(state()).toBeNull();
      await answer(0, 'resolve', rows('spertcfd', 'Secret plan'));
      await act(() => vi.advanceTimersByTimeAsync(31_000));
      expect([state(), said()]).toEqual([null, '']);
    } finally {
      vi.useRealTimers();
    }
  });
});
