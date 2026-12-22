// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// An account that cannot be reached [T15]: the page says so, never shows an empty place, and tries again by itself.
// A refusal is an answer: it is never put down to the connection [Y1].
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib());
vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation);

import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { button, click, loadApp, pageSettles, tiles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, putInAccount } from '@/lib/account/__tests__/page-load';

const main = () => document.querySelector('main')!.textContent!;
const WORDS = 'Couldn\'t reach your account.';
const later = async (ms: number) => { await act(() => vi.advanceTimersByTimeAsync(ms)); await pageSettles(); };

beforeEach(() => {
  newWorld();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  putInAccount('u1', aProject('c1', 'Theirs'));
  localStorage.setItem('spertcfd-acct:hint', '1');
  accept();
  world().currentUser = person('u1');
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('the first list does not come', () => {
  beforeEach(async () => { world().online = false; await loadApp(); });

  it('Projects, CFD and Settings\' export list say so, and none of them calls it empty', async () => {
    expect(main()).toContain(WORDS);
    expect(main()).not.toContain('Welcome');
    expect(screen.queryByRole('button', { name: 'New Project' })).toBeNull();
    await click('CFD');
    expect(main()).toContain(WORDS);
    await click('Settings');
    expect(main()).toContain(WORDS);
    expect(main()).not.toContain('No projects to export.');
    expect(main()).toContain('Notifications');
    await click('About');
    expect(main()).not.toContain(WORDS);
  });

  it.each([['by itself, in time', () => later(15_000)], ['when the browser is back online', async () => { act(() => { window.dispatchEvent(new Event('online')); }); await pageSettles(); }], ['at "Try again"', () => click('Try again')]])('it is asked again: %s', async (_how, again) => {
    await later(1_000);
    expect(tiles()).toEqual([]);
    world().online = true; // nobody tells the page: `connect()` would have the listener bring the list
    await again();
    expect(tiles()).toEqual(['Theirs']);
    expect(main()).not.toContain(WORDS);
  });

  it('still nothing: the words stay, and it goes on asking', async () => {
    await later(15_000);
    await later(15_000);
    expect(main()).toContain(WORDS);
    world().online = true;
    await later(15_000);
    expect(tiles()).toEqual(['Theirs']);
  });
});

describe('the list has come', () => {
  it('and then the connection goes: the list stays on the screen', async () => {
    await loadApp();
    world().online = false;
    await later(60_000);
    expect(tiles()).toEqual(['Theirs']);
    expect(main()).not.toContain(WORDS);
  });

  it('the project opened with no connection: the same words, then the project, with no click', async () => {
    await loadApp();
    world().online = false;
    await click('Open CFD for Theirs');
    expect(main()).toContain(WORDS);
    world().online = true;
    await later(15_000);
    expect(main()).not.toContain(WORDS);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Theirs');
    expect(button('Add Row')).toBeTruthy();
  });

  it('another project opened while one is open, with no connection: never the first under the second\'s name', async () => {
    putInAccount('u1', aProject('c2', 'Second'));
    await loadApp();
    await click('Open CFD for Theirs');
    expect(button('Add Row')).toBeTruthy();
    world().online = false;
    await click('Projects');
    await click('Open CFD for Second');
    expect(main()).toContain(WORDS);
    expect(screen.queryByRole('button', { name: 'Add Row' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).not.toBe('Theirs');
    world().online = true;
    await later(15_000);
    expect(main()).not.toContain(WORDS);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Second');
  });

  it('a project slow to answer, and another opened meanwhile: the late answer is never shown in its place', async () => {
    putInAccount('u1', aProject('c2', 'Second'));
    await loadApp();
    world().holds = (what) => what === 'get spertcfd_projects/c1';
    await click('Open CFD for Theirs');
    expect(world().waiting.map((w) => w.what)).toEqual(['get spertcfd_projects/c1']);
    await click('Projects');
    await click('Open CFD for Second');
    const title = () => screen.getByRole('heading', { level: 1 }).textContent;
    expect(title()).toBe('Second');
    act(() => world().release());
    await pageSettles();
    expect(title()).toBe('Second');
  });

  it.each(['permission-denied', 'refused by the rules: not a member any more'])('a refusal is not the connection (%s)', async (how) => {
    await loadApp();
    if (how === 'permission-denied') world().fails = (what) => (what === 'get spertcfd_projects/c1' ? how : undefined);
    else world().docs.get('spertcfd_projects/c1')!.members = {};
    await click('Open CFD for Theirs');
    expect(main()).not.toContain(WORDS);
    await later(30_000);
    expect(main()).not.toContain(WORDS);
  });

  it('access is lost while it is open: never the words', async () => {
    await loadApp();
    await click('Open CFD for Theirs');
    world().docs.get('spertcfd_projects/c1')!.members = {};
    act(() => world().tell());
    await later(30_000);
    expect(main()).not.toContain(WORDS);
  });
});
