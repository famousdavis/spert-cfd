// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// The notices of the account session on the whole page (SPEC §12, §13.3): their order, a save that was given up (W-3),
// and that none of them outlives its session (Y3, Y4).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib());
vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation);

import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { button, click, loadApp, pageSettles, tiles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';

const LOST = 'Some changes in this tab weren\'t saved.';
const said = () => [...document.querySelectorAll('[data-sf="notices"] .sf-notice')].map((n) => n.querySelector('p, div')!.textContent!.slice(0, 60));
const count = (text: string) => document.querySelector('[data-sf="notices"]')!.textContent!.split(text).length - 1;
const enter = async (uid: string) => { accept(); act(() => world().report(person(uid))); await pageSettles(); };
const leave = async () => { act(() => world().report(null)); await pageSettles(); };
const refuse = (id: string) => { world().fails = (what) => (what === `set spertcfd_projects/${id}` ? 'permission-denied' : undefined); };
/** A project whose name cannot be read: the page says a value was set aside. */
const damaged = (uid: string, id: string, members = { [uid]: 'owner' }) => putInAccount(uid, aProject(id, 'Damaged'), { workflow: 'not a list', members });

beforeEach(() => {
  newWorld();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  localStorage.setItem('spert_firstRun_seen', 'true');
  putInAccount('u1', aProject('c1', 'Open one'));
  putInAccount('u1', aProject('c2', 'Closed one'));
  putInAccount('u2', aProject('c3', 'Of the second'));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('a save that is given up is said once, at once [W-3]', () => {
  it('of the open project', async () => {
    await loadApp();
    await enter('u1');
    await click('Open CFD for Open one');
    refuse('c1');
    await click('Add Row');
    await click('Add');
    expect(count(LOST)).toBe(1);
    await click('Got it');
    expect(count(LOST)).toBe(0);
  });

  it('a rename of a project that is not open', async () => {
    await loadApp();
    await enter('u1');
    refuse('c2');
    await click('Edit Closed one');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Another name' } });
    await click('Update');
    expect(count(LOST)).toBe(1);
  });

  it('[control] a save that lands says nothing', async () => {
    await loadApp();
    await enter('u1');
    await click('Open CFD for Open one');
    await click('Add Row');
    await click('Add');
    expect(count(LOST)).toBe(0);
    expect(world().projects().find((p) => p.id === 'c1')!.snapshots).toHaveLength(2);
  });
});

describe('no notice outlives its session', () => {
  it('a save given up: not at the ending, nor for the next person', async () => {
    await loadApp();
    await enter('u1');
    await click('Open CFD for Open one');
    refuse('c1');
    await click('Add Row');
    await click('Add');
    expect(count(LOST)).toBe(1);
    world().fails = () => undefined;
    await enter('u2');
    expect(count(LOST)).toBe(0);
  });

  it('how a session ended: gone at the next sign-in, and it does not come back with the sign-out after', async () => {
    const app = await loadApp();
    await enter('u1');
    await leave();
    expect(said()[0]).toMatch(/^You were signed out\. Sign in again/);
    await enter('u2');
    expect(said().join()).not.toContain('You were signed out');
    await act(() => app.signOutByChoice());
    await pageSettles();
    expect(said().join()).not.toContain('You were signed out');
  });

  it('the Terms changed: the same', async () => {
    localStorage.setItem('spertcfd-acct:hint', '1');
    world().currentUser = person('u1');
    await loadApp();
    expect(said()[0]).toMatch(/^You were signed out because the Terms/);
    await enter('u2');
    expect(said().join()).not.toContain('because the Terms');
  });

  it('a cloud-load notice of a project both can see: the "Got it" of one is not the other\'s', async () => {
    damaged('u1', 'd1', { u1: 'owner', u2: 'editor' });
    await loadApp();
    const cloudLoad = () => [...document.querySelectorAll<HTMLElement>('[data-sf="notices"] .sf-notice')].filter((n) => n.textContent!.includes('Damaged'));
    await enter('u1');
    expect(cloudLoad()).toHaveLength(1);
    fireEvent.click(within(cloudLoad()[0]).getByRole('button'));
    expect(cloudLoad()).toHaveLength(0);
    await enter('u2');
    expect(tiles()).toContain('Damaged (Shared)');
    expect(cloudLoad()).toHaveLength(1);
    await leave();
    expect(cloudLoad()).toHaveLength(0);
  });
});

describe('their order [§12]', () => {
  it('signed out: invitation, how the session ended, the caution, the moved line', async () => {
    putInBrowser(aProject('b1', 'Mine here'));
    sessionStorage.setItem('spert:pendingInviteToken', 'a'.repeat(32));
    localStorage.setItem('spertcfd-acct:movedLine', JSON.stringify({ n: 1, at: '2026-12-21T10:00:00.000Z' }));
    localStorage.setItem('spertcfd-acct:hint', '1');
    world().currentUser = person('u1');
    await loadApp();
    expect(said().map((s) => s.slice(0, 24))).toEqual([
      'You\'ve been invited to a ', 'You were signed out beca', 'Your data exists only in', '1 project was moved from',
    ].map((s) => s.slice(0, 24)));
  });

  it('signed in: a lost change before the candidates line, which is on Projects alone', async () => {
    putInBrowser(aProject('b1', 'Mine here'));
    await loadApp();
    await enter('u1');
    refuse('c2');
    await click('Edit Closed one');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Another name' } });
    await click('Update');
    expect(said()).toEqual([LOST, 'This browser has 1 project that isn\'t in your account.']);
    await click('CFD');
    expect(said()).toEqual([LOST]);
  });

  it('"Don\'t show again for these" takes the line away; the dialog still offers them', async () => {
    putInBrowser(aProject('b1', 'Mine here'));
    await loadApp();
    await enter('u1');
    await click('Don\'t show again for these');
    expect(said()).toEqual([]);
    fireEvent.click(document.querySelector('header .sf-chip')!);
    expect(screen.getByRole('dialog').textContent).not.toContain('This browser has');
    expect(button('Review…')).toBeTruthy();
  });
});
