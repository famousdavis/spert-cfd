// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// This browser's own projects outlive every session (I4; v0.19.0's test of the same name, rewritten for v0.27.0): the
// whole page is loaded with projects in this browser, someone signs in, and the session ends in each way it can. The
// stored projects, their settings and the kept copies are the same bytes, and they are what the page then shows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib());
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams() }));

import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { button, click, loadApp, pageSettles, tiles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, everything, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';

const own = () => Object.fromEntries(Object.entries(everything()).filter(([k]) => !k.startsWith('spertcfd-acct:') && k !== 'spert_tos_accepted_version'));

beforeEach(() => {
  newWorld();
  putInBrowser(aProject('b1', 'Mine here'), aProject('b2', 'Mine too'));
  localStorage.setItem('spertcfd-active-project', 'b2');
  localStorage.setItem('spertcfd-kept-copies', '["b2"]');
  localStorage.setItem('spertcfd-project-prefs', JSON.stringify({ b1: { color: '#0070f3' } }));
  putInAccount('u1', aProject('c1', 'In the account'));
  putInAccount('u2', aProject('c2', 'Of the second'));
});
afterEach(cleanup);

async function signedIn() {
  const app = await loadApp();
  expect(tiles()).toEqual(['Mine here', 'Mine too']);
  const before = own();
  accept();
  act(() => world().report(person('u1')));
  await pageSettles();
  expect(app.getSession().status).toBe('signedIn');
  expect(tiles()).toEqual(['In the account']);
  return { app, before };
}

describe('this browser\'s projects, after a session in it', () => {
  it.each([
    ['signed out by choice', async (app: Awaited<ReturnType<typeof loadApp>>) => { await act(() => app.signOutByChoice()); }],
    ['signed out in another tab', async () => { act(() => world().report(null)); }],
    ['asked for the Terms again, and signed out', async () => {
      localStorage.removeItem('spert_tos_accepted_version');
      act(() => world().report(person('u2')));
    }],
  ])('%s: the same bytes, and on the screen', async (_how, end) => {
    const { app, before } = await signedIn();
    await click('Open CFD for In the account'); // the account's open project is this page's only
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('In the account');
    await end(app);
    await pageSettles();
    expect(app.getSession().status).toBe('signedOut');
    expect(own()).toEqual(before);
    expect(tiles()).toEqual(['Mine here', 'Mine too']);
  });

  it('another person signs in: the same bytes, and only their account is on the screen', async () => {
    const { app, before } = await signedIn();
    accept();
    act(() => world().report(person('u2')));
    await pageSettles();
    expect(app.getSession().user?.uid).toBe('u2');
    expect(own()).toEqual(before);
    expect(tiles()).toEqual(['Of the second']);
  });

  it('what is made while signed in goes to the account, and only there', async () => {
    const { before } = await signedIn();
    fireEvent.click(button('New Project'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Made signed in' } });
    await click('Create');
    expect(world().projects().map((p) => p.name).sort()).toEqual(['In the account', 'Made signed in', 'Of the second']);
    expect(own()).toEqual(before);
  });
});
