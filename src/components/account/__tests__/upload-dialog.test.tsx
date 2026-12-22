// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// "Move Projects into Your Account" and what the tiles say afterwards, on the whole page (T4's surfaces; B8, Q7, S5, S8).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib());
vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation);

import { contentFingerprint, holdKey, writeHold } from '@/lib/account/holds';
import type { Project } from '@/types';
import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { button, click, loadApp, pageSettles, tiles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';

const dialog = () => screen.getByRole('dialog');
const rows = () => within(dialog()).getAllByRole('listitem').map((r) => r.textContent);
const line = () => document.querySelector('[data-sf="notices"]')!.textContent;
const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole('checkbox', { name }));
/** In this page, from the invitation-free dialog. */
const signIn = async (uid: string) => { accept(); world().popup = () => person(uid); fireEvent.click(document.querySelector('header .sf-chip')!); await click('Sign in with Google', dialog()); };
/** From elsewhere: another tab, or a restore. */
const enter = async (uid: string) => { accept(); act(() => world().report(person(uid))); await pageSettles(); };
const leave = async () => { act(() => world().report(null)); await pageSettles(); };
/** Unsent work, as a page that closed left it. */
function hold(driverId: string, project: Project, mayHaveLanded = false, at = '2026-12-18T00:00:00.000Z'): string {
  const key = holdKey('u1', driverId, project.id);
  writeHold(key, {
    sourceId: project.id, name: project.name, at, fp: contentFingerprint(project), project, shared: false, mayHaveLanded,
  });
  return key;
}

beforeEach(() => {
  newWorld();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  putInAccount('u1', aProject('c1', 'In the account'));
  putInBrowser(aProject('b1', 'First'), aProject('b2', 'Second'));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the dialog', () => {
  it('ticks nothing at first, and "Move" counts what is ticked', async () => {
    await loadApp();
    await enter('u1');
    expect(line()).toContain('This browser has 2 projects that aren\'t in your account.');
    await click('Review…');
    expect(rows()).toEqual(['FirstLast edited Jan 1, 2026', 'SecondLast edited Jan 1, 2026'].map((r) => r.replace('Jan 1', new Date('2026-01-02T00:00:00.000Z').getDate() === 1 ? 'Jan 1' : 'Jan 2')));
    expect(within(dialog()).getAllByRole('checkbox').map((c) => (c as HTMLInputElement).checked)).toEqual([false, false, false]);
    expect((button('Move 0 projects') as HTMLButtonElement).disabled).toBe(true);
    tick(/^Second/);
    expect(button('Move 1 project')).toBeTruthy();
    tick('Select all');
    expect(button('Move 2 projects')).toBeTruthy();
    tick('Select all');
    expect(button('Move 0 projects')).toBeTruthy();
    await click('Not now');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(world().projects().map((p) => p.id)).toEqual(['c1']);
  });

  it('while it moves: Escape, × and "Not now" do nothing, and nothing can be made or brought in behind it', async () => {
    const app = await loadApp();
    await enter('u1');
    await click('Review…');
    tick('Select all');
    world().holds = (what) => what.startsWith('set spertcfd_projects/');
    await click('Move 2 projects');
    const off = (name: string) => (button(name) as HTMLButtonElement).disabled;
    expect([off('Moving…'), off('Not now'), off('Close')]).toEqual([true, true, true]);
    expect(['New Project', 'Import projects from JSON', 'Load Sample'].map(off)).toEqual([true, true, true]);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(button('Close'));
    fireEvent.click(button('Not now'));
    await pageSettles();
    expect(app.getSession().offer).toMatchObject({ open: true, moving: true });
    expect(dialog()).toBeTruthy();
    await act(async () => { world().release(); });
    await pageSettles();
    expect(dialog().textContent).toContain('Moved 2 projects into u1@example.test.');
    expect((button('New Project') as HTMLButtonElement).disabled).toBe(false);
  });

  it('Close takes the copies out of this browser, and signed out it says so once', async () => {
    await loadApp();
    await enter('u1');
    await click('Review…');
    tick('Select all');
    await click('Move 2 projects');
    fireEvent.keyDown(document, { key: 'Escape' }); // the same as Close
    await pageSettles();
    expect(tiles().sort()).toEqual(['First', 'In the account', 'Second']);
    expect(localStorage.getItem('cfd-lab-project-b1')).toBeNull();
    await leave();
    expect(tiles()).toEqual([]);
    expect(line()).toMatch(/2 projects were moved from this browser into an account on /);
    await click('Got it', screen.getByText(/2 projects were moved/).parentElement!);
    expect(line()).not.toContain('were moved');
  });

  it('"Keep a copy" starts unticked for each result, whatever the last one was closed with', async () => {
    await loadApp();
    await enter('u1');
    const keep = () => within(dialog()).getByRole('checkbox') as HTMLInputElement;
    await click('Review…');
    tick(/^First/);
    await click('Move 1 project');
    expect(keep().checked).toBe(false);
    tick(/^Keep a copy in this browser/);
    expect(keep().checked).toBe(true);
    await click('Close', dialog().lastElementChild as HTMLElement);
    expect(localStorage.getItem('cfd-lab-project-b1')).not.toBeNull();
    await click('Review…');
    tick(/^Second/);
    await click('Move 1 project');
    expect(keep().checked).toBe(false);
    await click('Close', dialog().lastElementChild as HTMLElement);
    expect(localStorage.getItem('cfd-lab-project-b2')).toBeNull();
  });

  it('what could not be moved is named, with why', async () => {
    await loadApp();
    await enter('u1');
    await click('Review…');
    tick('Select all');
    world().fails = (what) => (what.startsWith('set spertcfd_projects/') ? 'permission-denied' : undefined);
    await click('Move 2 projects');
    expect(within(dialog()).getAllByRole('listitem').map((r) => r.textContent!.split(':')[0])).toEqual(['First', 'Second']);
    expect(within(dialog()).queryByRole('checkbox')).toBeNull(); // nothing moved: no copy to keep
    await click('Close', dialog().lastElementChild as HTMLElement);
    expect(line()).toContain('This browser has 2 projects that aren\'t in your account.');
  });
});

describe('a copy kept here [Q7]', () => {
  it('has its line on its tile signed out, is not offered again, and once edited is', async () => {
    await loadApp();
    await enter('u1');
    await click('Review…');
    tick(/^First/);
    await click('Move 1 project');
    tick(/^Keep a copy in this browser/);
    await click('Close', dialog().lastElementChild as HTMLElement);
    await leave();
    const said = () => [...document.querySelectorAll('.sf-tiles > li')].filter((t) => t.textContent!.includes('Copy · changes here don\'t reach your account')).map((t) => t.querySelector('button[aria-label^="Open CFD"]')!.getAttribute('aria-label'));
    expect(said()).toEqual(['Open CFD for First']);

    await enter('u1');
    expect(line()).toContain('This browser has 1 project that isn\'t in your account.');
    expect(document.body.textContent).not.toContain('Copy · changes'); // signed in: the account's own tiles
    await leave();
    await click('Open CFD for First');
    await click('Add Row');
    await click('Add');
    await signIn('u1');
    expect(rows().map((r) => r!.slice(0, 5))).toEqual(['First', 'Secon']); // opened by itself: touched in this page
  });
});

describe('two people in one browser [B8]', () => {
  it('a move the first one began and did not finish is nobody else\'s to see; the first one\'s next sign-in finishes it', async () => {
    putInAccount('u2', aProject('c2', 'Of the second'));
    await loadApp();
    await enter('u1');
    await click('Review…');
    tick(/^First/);
    world().holds = (what) => what.startsWith('set spertcfd_projects/');
    await click('Move 1 project');
    expect(Object.keys(localStorage).filter((k) => k.startsWith('spertcfd-acct:upload:u1:'))).toHaveLength(1);
    await enter('u2');
    world().release();
    await pageSettles();
    expect(tiles()).toEqual(['Of the second']);
    expect(line()).toContain('This browser has 1 project that isn\'t in your account.');
    await click('Review…');
    expect(rows().map((r) => r!.slice(0, 6))).toEqual(['Second']);
    await click('Not now');
    await enter('u1');
    expect(tiles().sort()).toEqual(['First', 'In the account']);
    expect(localStorage.getItem('cfd-lab-project-b1')).toBeNull();
  });
});

describe('unsent changes held here', () => {
  it('two of one project are told apart by when each was held, its time with it; a project of this browser has its day alone [BB6]', async () => {
    const project = aProject('c9', 'Held one'); // last edited on January 2, in the account
    const [one, two] = [new Date(2026, 11, 18, 14, 5, 9), new Date(2026, 11, 18, 14, 5, 12)];
    hold('d1', project, false, one.toISOString());
    hold('d2', project, false, two.toISOString());
    await loadApp();
    await enter('u1');
    if (!screen.queryByRole('dialog')) await click('Review…');
    const day = (iso: string) => `Jan ${new Date(iso).getDate()}, 2026`;
    expect(rows()).toEqual([
      `FirstLast edited ${day('2026-01-02T00:00:00.000Z')}`,
      `SecondLast edited ${day('2026-01-02T00:00:00.000Z')}`,
      `Unsent changes to Held oneLast edited Dec 18, 2026, ${one.toLocaleTimeString()}`,
      `Unsent changes to Held oneLast edited Dec 18, 2026, ${two.toLocaleTimeString()}`,
    ]);
    expect(one.toLocaleTimeString()).not.toBe(two.toLocaleTimeString());
  });

  it('one that may already be in the account, and nothing else: "Review…" with no count [S5]', async () => {
    localStorage.removeItem('cfd-lab');
    localStorage.removeItem('cfd-lab-project-b1');
    localStorage.removeItem('cfd-lab-project-b2');
    hold('d1', aProject('c9', 'Held one'), true);
    await loadApp();
    await enter('u1');
    expect(line()).not.toContain('This browser has');
    if (screen.queryByRole('dialog')) await click('Not now');
    fireEvent.click(document.querySelector('header .sf-chip')!);
    expect(dialog().textContent).not.toContain('This browser has');
    await click('Review…', dialog());
    expect(rows()[0]).toContain('Unsent changes to Held one');
  });
});
