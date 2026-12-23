// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// A page that closes, or is gone in the middle of an ending, on the whole page (SPEC §10, §13.3, §13.4): what the
// account does not have is held once, whole, for this account alone; and nothing of this browser's is touched.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib());
vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation);

import type { Project } from '@/types';
import type { Hold } from '@/lib/account/holds';
import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { button, click, closeApp, loadApp, pageSettles, tiles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, everything, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';

const PREFIX = 'spertcfd-acct:unsent:';
const holds = (): Hold[] => Object.entries(everything()).filter(([k]) => k.startsWith(PREFIX)).map(([, v]) => JSON.parse(v));
const own = () => Object.fromEntries(Object.entries(everything()).filter(([k]) => k.startsWith('cfd-lab') || k === 'spertcfd-kept-copies'));
const heldDays = (p: Project) => p.snapshots.length;
const h1 = () => screen.getByRole('heading', { level: 1 }).textContent;
const cells = () => screen.getAllByRole('spinbutton', { hidden: true }).filter((c) => c.closest('table')) as HTMLInputElement[];

const signedIn = () => {
  localStorage.setItem('spertcfd-acct:hint', '1');
  accept();
  world().currentUser = person('u1');
  return loadApp();
};
const addRow = async () => { await click('Add Row'); await click('Add'); };

beforeEach(() => {
  newWorld();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.setItem('spert_firstRun_seen', 'true');
  putInBrowser(aProject('b1', 'Mine here'));
  putInAccount('u1', aProject('c1', 'Open one', { _originRef: 'o', _storageRef: 's' } as Partial<Project>), { schemaVersion: '1' });
  putInAccount('u1', aProject('c2', 'Closed one'));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

describe('`pagehide` with something unsent [Q1]', () => {
  it.each([
    ['handed over, no answer yet', async () => { world().holds = (what) => what === 'set spertcfd_projects/c1'; await addRow(); }, 2],
    ['no connection', async () => { world().online = false; await addRow(); }, 2],
    ['refused for now, and waiting to be sent again', async () => { world().fails = (what) => (what === 'set spertcfd_projects/c1' ? 'resource-exhausted' : undefined); await addRow(); }, 2],
    ['a number typed and not left yet', async () => { world().online = false; fireEvent.focus(cells()[0]); fireEvent.change(cells()[0], { target: { value: '77' } }); }, 1],
  ])('%s: one hold, whole, with nothing of the account\'s own in it', async (_state, begin, days) => {
    await signedIn();
    await click('Open CFD for Open one');
    await begin();
    if (days === 1) cells()[0].focus();
    closeApp();
    expect(holds()).toHaveLength(1);
    const { project, name, sourceId, shared } = holds()[0];
    expect([name, sourceId, shared, heldDays(project)]).toEqual(['Open one', 'c1', false, days]);
    if (days === 1) expect(JSON.stringify(project.snapshots)).toContain('77');
    expect(Object.keys(project).filter((k) => ['owner', 'members', 'schemaVersion', '_originRef', '_storageRef'].includes(k))).toEqual([]);

    world().online = true;
    world().fails = () => undefined;
    world().holds = () => false;
    world().currentUser = person('u2');
    const theirs = await loadApp();
    expect(theirs.getSession().user?.uid).toBe('u2');
    expect(theirs.getSession().candidates.map((c) => c.kind)).toEqual(['browser']);
    closeApp();
    world().currentUser = person('u1');
    const mine = await signedIn();
    expect(mine.getSession().candidates.filter((c) => c.kind === 'held').map((c) => c.name)).toEqual(['Open one']);
    expect(world().projects()).toHaveLength(2); // nothing is sent by itself
  });

  it('nothing unsent: none', async () => {
    await signedIn();
    await click('Open CFD for Open one');
    await addRow();
    closeApp();
    expect(holds()).toEqual([]);
    expect(world().projects().find((p) => p.id === 'c1')!.snapshots).toHaveLength(2);
  });

  it('signed out: none, and this browser has what was being typed', async () => {
    await loadApp();
    await click('Open CFD for Mine here');
    cells()[0].focus();
    fireEvent.change(cells()[0], { target: { value: '77' } });
    closeApp();
    expect(holds()).toEqual([]);
    expect(localStorage.getItem('cfd-lab-project-b1')).toContain('77');
  });

  it('two projects: one each; and told twice, still one each', async () => {
    await signedIn();
    await click('Open CFD for Open one');
    world().online = false;
    await addRow();
    await click('Projects');
    await click('Edit Closed one');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Renamed' } });
    await click('Update');
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    closeApp();
    expect(holds().map((x) => [x.sourceId, x.name]).sort()).toEqual([['c1', 'Open one'], ['c2', 'Renamed']]);
  });
});

describe('a page gone in the middle of "Keep them in this browser and sign out"', () => {
  /** Everything this browser is told after its `n`th change is lost, as when the page is gone. Returns who was signed in then. */
  async function endingCutAfter(n: number) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    await signedIn();
    await click('Open CFD for Open one');
    world().online = false;
    await addRow();
    await click(/^Signed in as/);
    await click('Sign out');
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    let changes = 0;
    let who = world().currentUser;
    const real = { set: Storage.prototype.setItem, remove: Storage.prototype.removeItem };
    const cut = (go: () => void) => { if (changes < n) { changes++; go(); who = world().currentUser; } else changes = Infinity; };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) { if (this === sessionStorage) real.set.call(this, k, v); else cut(() => real.set.call(this, k, v)); });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, k) { if (this === sessionStorage) real.remove.call(this, k); else cut(() => real.remove.call(this, k)); });
    await click('Keep them in this browser and sign out');
    const wasCut = changes === Infinity;
    if (!wasCut) who = world().currentUser;
    vi.mocked(Storage.prototype.setItem).mockRestore();
    vi.mocked(Storage.prototype.removeItem).mockRestore();
    closeApp({ killed: true });
    vi.useRealTimers();
    world().online = true;
    world().currentUser = who;
    return wasCut;
  }

  it('after every one of its changes: this browser\'s projects as they were, a hold whole or none, and offered at the next load', async () => {
    const seen: number[] = [];
    for (let n = 0; ; n++) {
      cleanup();
      newWorld();
      localStorage.setItem('spert_firstRun_seen', 'true');
      putInBrowser(aProject('b1', 'Mine here'));
      putInAccount('u1', aProject('c1', 'Open one'));
      const before = own();
      const wasCut = await endingCutAfter(n);
      expect(own()).toEqual(before);
      expect(holds().map((x) => heldDays(x.project))).toEqual(n === 0 ? [] : [2]);
      seen.push(holds().length);

      const next = await loadApp();
      if (next.getSession().status === 'signedOut') {
        expect(tiles()).toEqual(['Mine here']);
        accept();
        act(() => world().report(person('u1')));
        await pageSettles();
      }
      expect(tiles()).toEqual(['Open one']);
      expect(next.getSession().candidates.filter((c) => c.kind === 'held')).toHaveLength(n === 0 ? 0 : 1);
      closeApp({ killed: true });
      if (!wasCut) break;
    }
    expect(seen.length).toBeGreaterThan(3); // the ending changes this browser more than twice
  }, 60_000);
});

describe('a reload with the CFD tab open lands on Projects', () => {
  it('signed in: no project open', async () => {
    await signedIn();
    await click('Open CFD for Open one');
    expect(h1()).toBe('Open one');
    closeApp();
    await signedIn();
    expect(h1()).toBe('Projects');
    expect(tiles().sort()).toEqual(['Closed one', 'Open one']);
    await click('CFD');
    expect(screen.queryByRole('button', { name: 'Add Row' })).toBeNull();
  });

  it('signed out: the project open here is still the one the CFD tab shows', async () => {
    await loadApp();
    await click('Open CFD for Mine here');
    closeApp();
    await loadApp();
    expect(h1()).toBe('Projects');
    await click('CFD');
    expect(h1()).toBe('Mine here');
    expect(button('Add Row')).toBeTruthy();
  });
});
