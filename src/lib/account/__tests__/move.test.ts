// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordKept } from '@/lib/kept-copies';
import { REASON_FAILED, REASON_UNREACHABLE } from '@/lib/spert-account';
import type { Project } from '@/types';
import { contentFingerprint, holdKey, writeHold } from '../holds';
import { newWorld, person, settle, world, type Raw } from './fake-suite';
import { aProject, accept, everything, loadPage, putInAccount, putInBrowser, type PageLoad } from './page-load';

vi.mock('firebase/firestore', async () => (await import('./fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('./fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('./fake-suite')).firebaseLib());

const PREFS = 'spertcfd-project-prefs';
const LOG = [{ action: 'created' as const, timestamp: '2026-01-01T00:00:00.000Z', actor: 'someone-else' }];
const mine = aProject('b1', 'Mine', { _changeLog: LOG });
const other = aProject('b2', 'Other');
const copies = (name = 'Mine') => world().projects().filter((p) => p.name === name);
const here = (id = 'b1') => localStorage.getItem(`cfd-lab-project-${id}`);
const index = () => JSON.parse(localStorage.getItem('cfd-lab')!).projectIds as string[];
const records = (): Raw[] => Object.entries(everything()).filter(([k]) => k.startsWith('spertcfd-acct:upload:')).map(([, v]) => JSON.parse(v));
const settings = (): Raw => world().docs.get('spertcfd_settings/u1') ?? {};
const editHere = (id = 'b1') => {
  const p = JSON.parse(here(id)!);
  localStorage.setItem(`cfd-lab-project-${id}`, JSON.stringify({ ...p, snapshots: [...p.snapshots, { date: '2026-02-01', counts: { s1: 77 } }] }));
};
const refuse = (what: string, code = 'permission-denied') => { world().fails = (x) => (x.startsWith(what) ? code : undefined); };
const work = () => { world().fails = () => undefined; };
const offered = (page: PageLoad) => page.getSession().candidates.map((c) => c.name);

/** A load with `u1` signed in. */
const signedInLoad = async (how?: { beside: boolean }): Promise<PageLoad> => {
  accept();
  localStorage.setItem('spertcfd-acct:hint', '1');
  world().currentUser = person('u1');
  return loadPage(how);
};
async function move(page: PageLoad, ...ids: string[]) {
  page.reviewCandidates();
  await page.moveTicked(ids);
  return page.getSession().offer.result!;
}
function held(driverId: string, project: Project): string {
  const key = holdKey('u1', driverId, project.id);
  writeHold(key, {
    sourceId: project.id, name: project.name, at: '2026-12-18T00:00:00.000Z', fp: contentFingerprint(project), project,
    shared: false, mayHaveLanded: false,
  });
  return key;
}

beforeEach(() => {
  newWorld();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  world().docs.set('users/u1', { tosVersion: '10-26-2026' });
  putInBrowser(mine, other);
  localStorage.setItem(PREFS, JSON.stringify({ b1: { color: 'teal', archived: true } }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('a move', () => {
  it('makes a new project of the mover’s, whole, with its log, its colour and its place; and the copy goes at Close', async () => {
    const page = await signedInLoad();
    const result = await move(page, 'b1', 'b2');
    expect(result).toMatchObject({ moved: [{ id: 'b1', held: false }, { id: 'b2', held: false }], failed: [], noRoom: 0 });
    const [copy] = copies();
    expect(copy.id).not.toBe('b1');
    expect(copy).toMatchObject({
      owner: 'u1', members: { u1: 'owner' }, createdAt: mine.createdAt, workflow: mine.workflow, snapshots: mine.snapshots, settings: mine.settings,
    });
    expect(copy._changeLog.map((e: Raw) => [e.action, e.actor])).toEqual([['created', 'someone-else'], ['uploaded', 'u1'], ['created', 'u1']]);
    expect(settings()).toEqual({ projectPrefs: { [copy.id]: { color: 'teal', archived: true } }, projectOrder: [copy.id, copies('Other')[0].id] });
    expect(records().map((r) => r.state)).toEqual(['moved', 'moved']);
    expect(here()).not.toBeNull();
    expect(page.names().sort()).toEqual(['Mine', 'Other']);

    await page.closeResult(false);
    expect(index()).toEqual([]);
    expect(here()).toBeNull();
    expect(localStorage.getItem(PREFS)).toBeNull();
    expect(records()).toEqual([]);
    expect(JSON.parse(localStorage.getItem('spertcfd-acct:movedLine')!).n).toBe(2);
    expect(page.getSession()).toMatchObject({ candidates: [], offer: { open: false, result: null } });
  });

  it('writes its record, and reads it back, before the account hears of it', async () => {
    const page = await signedInLoad();
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (!k.includes(':upload:')) real.call(this, k, v); // refused in silence
    });
    const result = await move(page, 'b1');
    expect(result.failed).toEqual([{ name: 'Mine', reason: REASON_FAILED }]);
    expect(copies()).toEqual([]);
  });

  it('a double click moves once; and nothing closes the dialog while it runs', async () => {
    const page = await signedInLoad();
    page.reviewCandidates();
    world().holds = (what) => what.startsWith('set spertcfd_projects');
    const first = page.moveTicked(['b1']);
    const second = page.moveTicked(['b1']);
    await settle();
    page.closeOffer();
    expect(page.getSession().offer).toMatchObject({ open: true, moving: true });
    world().release();
    await Promise.all([first, second]);
    expect(copies()).toHaveLength(1);
    expect(page.getSession().offer.result!.moved).toHaveLength(1);
    page.closeOffer();
    expect(page.getSession().offer.open).toBe(false);
  });

  it('waits for an import in flight', async () => {
    const page = await signedInLoad();
    let imported = () => {};
    page.importUntil(new Promise((resolve) => { imported = resolve; }));
    const moving = move(page, 'b1');
    await settle();
    expect(copies()).toEqual([]);
    imported();
    await moving;
    expect(copies()).toHaveLength(1);
  });

  it('one the account turns out to have, or another tab moved meanwhile, is not moved again', async () => {
    const page = await signedInLoad();
    putInAccount('u1', { ...aProject('b1', 'Mine'), createdAt: mine.createdAt });
    localStorage.setItem('spertcfd-acct:upload:u1:b2', JSON.stringify({ accountId: 'x', at: '', fp: '', state: 'moved', name: '' }));
    page.reviewCandidates();
    await page.moveTicked(['b1', 'b2']);
    expect(world().projects()).toHaveLength(1);
    expect(page.getSession().offer).toMatchObject({ open: false, result: null });
  });

  it('at 1,000 colours the project moves without its colour, and the result counts it', async () => {
    const full = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`p${i}`, { color: 'teal' }]));
    world().docs.set('spertcfd_settings/u1', { projectPrefs: full });
    const page = await signedInLoad();
    expect(await move(page, 'b1')).toMatchObject({ moved: [{ id: 'b1' }], noRoom: 1, failed: [] });
    expect(Object.keys(settings().projectPrefs)).toHaveLength(1000);
    expect(settings().projectOrder).toEqual([copies()[0].id]);
  });
});

describe('a page that goes in the middle of a move', () => {
  // The account's own writes are three: the project, its colour, its place.
  it.each([0, 1, 2, 3])('after %i of its writes: the next load finishes it, once', async (after) => {
    const page = await signedInLoad();
    let n = 0;
    if (after === 0) world().holds = (what) => what.startsWith('set spertcfd_projects');
    else world().landed = () => ++n === after;
    void move(page, 'b1');
    await settle();
    expect(copies()).toHaveLength(after === 0 ? 0 : 1);
    expect(records()).toMatchObject([{ state: 'pending' }]);
    expect(here()).not.toBeNull();
    world().landed = () => {};
    world().holds = () => false;
    // Changed on another device since it landed: finishing the move writes none of it again.
    if (after > 0) world().docs.get(`spertcfd_projects/${copies()[0].id}`)!.snapshots = [];

    const again = await signedInLoad();
    const [copy, ...more] = copies();
    expect(more).toEqual([]);
    expect(copy.snapshots).toEqual(after > 0 ? [] : mine.snapshots);
    expect(settings()).toEqual({ projectPrefs: { [copy.id]: { color: 'teal', archived: true } }, projectOrder: [copy.id] });
    expect(here()).toBeNull();
    expect(localStorage.getItem(PREFS)).toBeNull();
    expect(records()).toEqual([]);
    expect(again.names()).toEqual(['Mine']);
    expect(offered(again)).toEqual(['Other']);
    expect(again.getSession().offer).toMatchObject({ open: false, result: null });
  });

  it('after it, with the result still up', async () => {
    await move(await signedInLoad(), 'b1');
    await signedInLoad();
    expect(copies()).toHaveLength(1);
    expect([here(), records()]).toEqual([null, []]);
  });

  it('not started, and edited since: nothing is created, and it is offered again', async () => {
    const page = await signedInLoad();
    world().holds = (what) => what.startsWith('set spertcfd_projects');
    void move(page, 'b1');
    await settle();
    editHere();
    const again = await signedInLoad();
    expect([copies(), records()]).toEqual([[], []]);
    expect(offered(again)).toEqual(['Mine', 'Other']);
  });
});

describe('what stops a move', () => {
  it('refused, and not there: the item is offered again, as it was [Y7]', async () => {
    const page = await signedInLoad();
    const before = here();
    refuse('set spertcfd_projects');
    expect(await move(page, 'b1', 'b2')).toMatchObject({
      moved: [], failed: [{ name: 'Mine', reason: REASON_FAILED }, { name: 'Other', reason: REASON_FAILED }],
    });
    expect(records()).toEqual([]);
    expect(here()).toBe(before);
    expect(offered(page)).toEqual(['Mine', 'Other']);
  });

  it('not reached: it waits for the next sign-in, which finishes it; the others are not tried', async () => {
    const page = await signedInLoad();
    refuse('set spertcfd_projects', 'unavailable');
    const result = await move(page, 'b1', 'b2');
    expect(result.failed).toEqual([{ name: 'Mine', reason: REASON_UNREACHABLE }, { name: 'Other', reason: REASON_UNREACHABLE }]);
    expect(records()).toMatchObject([{ name: 'Mine', state: 'pending' }]);
    expect(offered(page)).toEqual(['Other']);
    work();
    await signedInLoad();
    expect(copies()).toHaveLength(1);
    expect(here()).toBeNull();
  });

  it('the account cannot be read at all: nothing starts', async () => {
    const page = await signedInLoad();
    refuse('list', 'unavailable');
    expect(await move(page, 'b1')).toMatchObject({ moved: [], failed: [{ name: 'Mine', reason: REASON_UNREACHABLE }] });
    expect(records()).toEqual([]);
  });

  it('never answered: 30 s, then "not reached"; and a create still out is not issued a second time', async () => {
    const page = await signedInLoad();
    vi.useFakeTimers();
    world().holds = (what) => what.startsWith('set spertcfd_projects');
    page.reviewCandidates();
    void page.moveTicked(['b1']);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(page.getSession().offer.moving).toBe(true);
    await vi.advanceTimersByTimeAsync(2_000);
    await settle();
    expect(page.getSession().offer).toMatchObject({ moving: false, result: { failed: [{ reason: REASON_UNREACHABLE }] } });
    world().release();
    await settle();
    expect(copies()).toHaveLength(1);
    expect(world().log.filter((x) => x.startsWith('set spertcfd_projects'))).toHaveLength(1);
  });

  it('its colour refused: the copy stays here until the account has it too', async () => {
    const page = await signedInLoad();
    refuse('set spertcfd_settings');
    expect(await move(page, 'b1')).toMatchObject({ moved: [], failed: [{ reason: REASON_FAILED }] });
    expect(records()).toMatchObject([{ state: 'pending' }]);
    await signedInLoad(); // refused again
    expect(here()).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(PREFS)!)).toHaveProperty('b1');
    work();
    await signedInLoad();
    expect(settings().projectPrefs[copies()[0].id]).toEqual({ color: 'teal', archived: true });
    expect(here()).toBeNull();
    expect(copies()).toHaveLength(1);
  });

  it('the session ends with a write never answered: the same person can sign in again in this page, and it is finished', async () => {
    const page = await signedInLoad();
    world().holds = (what) => what.startsWith('set spertcfd_projects');
    void move(page, 'b1');
    await settle();
    world().report(null);
    await settle();
    world().release();
    accept();
    world().popup = () => person('u1');
    await page.signIn('google');
    await settle();
    expect(records()).toEqual([]);
    expect(copies()).toHaveLength(1);
    expect(page.names()).toEqual(['Mine']);
  });

  it('the session ends: no result, no step of it later, and the next sign-in finishes it', async () => {
    const page = await signedInLoad();
    world().holds = (what) => what.startsWith('set spertcfd_projects');
    void move(page, 'b1');
    await settle();
    world().report(null);
    await settle();
    const before = everything();
    world().release();
    await settle();
    expect(everything()).toEqual(before);
    expect(page.getSession()).toMatchObject({ status: 'signedOut', offer: { open: false, moving: false, result: null } });
    expect(page.names()).toEqual(['Mine', 'Other']);
    await signedInLoad();
    expect(copies()).toHaveLength(1);
    expect(here()).toBeNull();
  });
});

describe('Close', () => {
  it('edited since it was sent: it stays here, and is offered as what it may be', async () => {
    const page = await signedInLoad();
    await move(page, 'b1');
    editHere();
    const edited = here();
    await page.closeResult(false);
    expect(here()).toBe(edited);
    expect(records()).toEqual([]);
    expect(page.getSession().candidates.map((c) => [c.name, c.may])).toEqual([['Mine', true], ['Other', false]]);
  });

  it('a new colour here is an edit too', async () => {
    const page = await signedInLoad();
    await move(page, 'b1');
    localStorage.setItem(PREFS, JSON.stringify({ b1: { color: 'rose' } }));
    await page.closeResult(false);
    expect(here()).not.toBeNull();
    expect(JSON.parse(localStorage.getItem(PREFS)!)).toEqual({ b1: { color: 'rose' } });
  });

  it('nothing is awaited between the test and the removal', async () => {
    const page = await signedInLoad();
    await move(page, 'b1');
    const order: string[] = [];
    const get = Storage.prototype.getItem;
    const remove = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, k) {
      if (k === 'cfd-lab-project-b1') { order.push('read'); void Promise.resolve().then(() => order.push('a wait')); }
      return get.call(this, k);
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, k) {
      if (k === 'cfd-lab-project-b1') order.push('removed');
      remove.call(this, k);
    });
    await page.closeResult(false);
    expect(order[order.indexOf('removed') - 1]).toBe('read');
  });

  it('the account does not have it: it stays here, offered again', async () => {
    const page = await signedInLoad();
    await move(page, 'b1');
    world().docs.delete(`spertcfd_projects/${copies()[0].id}`);
    await page.closeResult(false);
    expect(here()).not.toBeNull();
    expect(records()).toEqual([]);
  });

  it('no answer: both stay, and the next sign-in clears them', async () => {
    const page = await signedInLoad();
    await move(page, 'b1');
    refuse('get spertcfd_projects', 'unavailable');
    await page.closeResult(false);
    expect(here()).not.toBeNull();
    expect(records()).toMatchObject([{ state: 'moved' }]);
    expect(page.getSession().offer.open).toBe(false);
    expect(offered(page)).toEqual(['Other']);
    work();
    await signedInLoad();
    expect([here(), records()]).toEqual([null, []]);
  });
});

describe('Keep a copy', () => {
  it('leaves this browser as it was, out of the offer until it is edited', async () => {
    const page = await signedInLoad();
    const before = [here(), localStorage.getItem('cfd-lab'), localStorage.getItem(PREFS)];
    await move(page, 'b1');
    await page.closeResult(true);
    expect([here(), localStorage.getItem('cfd-lab'), localStorage.getItem(PREFS)]).toEqual(before);
    expect(records()).toMatchObject([{ state: 'kept' }]);
    expect(localStorage.getItem('spertcfd-acct:movedLine')).toBeNull();
    expect(offered(await signedInLoad())).toEqual(['Other']);
    editHere();
    expect(offered(await signedInLoad())).toEqual(['Mine', 'Other']);
    expect(copies()).toHaveLength(1);
  });

  it('kept, edited, and moved again in the same session', async () => {
    const page = await signedInLoad();
    await move(page, 'b1');
    await page.closeResult(true);
    editHere();
    await page.read();
    vi.useFakeTimers();
    void move(page, 'b1');
    await vi.advanceTimersByTimeAsync(1_000);
    expect(page.getSession().offer.result).toMatchObject({ moved: [{ id: 'b1' }], failed: [] });
    expect(copies()).toHaveLength(2);
  });

  it('no room to mark it: said, the copy stays, and it is still recognised', async () => {
    const page = await signedInLoad();
    await move(page, 'b1');
    const real = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (v.includes('"kept"')) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, k, v);
    });
    await page.closeResult(true);
    expect(page.getSession().offer).toMatchObject({ open: true, result: { moved: [], failed: [], unmarked: 1 } });
    await page.closeResult(false);
    expect(page.getSession().offer.open).toBe(false);
    spy.mockRestore();
    expect(here()).not.toBeNull();
    expect(records()).toEqual([]);
    expect(offered(page)).toEqual(['Other']);
  });

  it('its record goes once the copy has', async () => {
    const page = await signedInLoad();
    await move(page, 'b1');
    await page.closeResult(true);
    localStorage.removeItem('cfd-lab-project-b1');
    await signedInLoad();
    expect(records()).toEqual([]);
  });
});

describe('holds', () => {
  const work1 = aProject('a1', 'Unsent');
  const work2 = { ...work1, snapshots: [{ date: '2026-03-01', counts: { s1: 1 } }] };

  it('two of one project, both ticked: two projects, and both keys gone at Close [S8]', async () => {
    const keys = [held('d1', work1), held('d2', work2)];
    const page = await signedInLoad();
    expect(await move(page, 'd1.a1', 'd2.a1')).toMatchObject({ moved: [{ held: true }, { held: true }] });
    expect(copies('Unsent').map((p) => p.snapshots[0].date).sort()).toEqual(['2026-01-05', '2026-03-01']);
    await page.closeResult(true); // a hold is never kept
    expect(keys.map((k) => localStorage.getItem(k))).toEqual([null, null]);
    expect(records()).toEqual([]);
    expect(localStorage.getItem('spertcfd-acct:movedLine')).toBeNull();
  });

  it('written again by a page that came back: only its record goes, and it stays on offer', async () => {
    held('d1', work1);
    const page = await signedInLoad();
    await move(page, 'd1.a1');
    held('d1', work2);
    await page.closeResult(false);
    expect(records()).toEqual([]);
    expect(offered(page)).toContain('Unsent');
  });

  it('one the account has goes by itself; not while its move is unfinished', async () => {
    const [key, moving] = [held('d1', work1), held('d2', work1)];
    putInAccount('u1', work1);
    localStorage.setItem('spertcfd-acct:upload:u1:d2.a1', JSON.stringify({ accountId: 'gone0001', at: '', fp: contentFingerprint(work1), state: 'pending', name: 'Unsent' }));
    refuse('get spertcfd_projects/gone0001', 'unavailable');
    await signedInLoad();
    expect(localStorage.getItem(key)).toBeNull();
    expect(localStorage.getItem(moving)).not.toBeNull();
  });
});

describe('two tabs', () => {
  it('a sign-in in one waits for the move in the other, and creates nothing', async () => {
    const one = await signedInLoad();
    world().holds = (what) => what.startsWith('set spertcfd_projects');
    const moving = move(one, 'b1');
    await settle();
    const two = await signedInLoad({ beside: true });
    expect(two.getSession().status).toBe('signedIn');
    world().release();
    await moving;
    await settle();
    expect(world().log.filter((x) => x.startsWith('set spertcfd_projects'))).toHaveLength(1);
    expect(copies()).toHaveLength(1);
  });

  describe('one with its result open, a sign-in in the other', () => {
    async function open(): Promise<PageLoad> {
      const one = await signedInLoad();
      await move(one, 'b1');
      await signedInLoad({ beside: true });
      expect(here()).not.toBeNull();
      expect(records()).toMatchObject([{ state: 'moved' }]);
      return one;
    }

    it('the copy and its record stay, and "Keep a copy" keeps it, through the next sign-in too', async () => {
      const one = await open();
      await one.closeResult(true);
      await signedInLoad({ beside: true });
      expect(here()).not.toBeNull();
      expect(records()).toMatchObject([{ state: 'kept' }]);
    });

    it('Close removes it', async () => {
      const one = await open();
      await one.closeResult(false);
      expect([here(), records()]).toEqual([null, []]);
    });

    it('Close with no answer from the account: the next sign-in in the other tab finishes it', async () => {
      const one = await open();
      refuse('get spertcfd_projects', 'unavailable');
      await one.closeResult(false);
      expect(here()).not.toBeNull();
      work();
      await signedInLoad({ beside: true });
      expect([here(), records()]).toEqual([null, []]);
    });

    it('signed out with it open: the next sign-in finishes it, whichever tab', async () => {
      await open();
      world().report(null);
      await settle();
      expect(here()).not.toBeNull();
      await signedInLoad({ beside: true });
      expect([here(), records()]).toEqual([null, []]);
    });

    it('kept while the other tab’s sign-in was at an earlier item: it stays', async () => {
      const one = await signedInLoad();
      await move(one, 'b1', 'b2');
      const first = records()[0]; // the pass takes them in this order
      const [early, late] = first.name === 'Mine' ? ['b1', 'b2'] : ['b2', 'b1'];
      one.getSession().offer.result!.moved.find((m) => m.id === early)!.release();
      world().holds = (what) => what === `get spertcfd_projects/${first.accountId}`;
      await signedInLoad({ beside: true });
      void one.closeResult(true);
      await settle();
      world().release();
      await settle();
      expect(here(late)).not.toBeNull();
    });
  });

  it('the same project ticked in both: one', async () => {
    const one = await signedInLoad();
    const two = await signedInLoad({ beside: true });
    await Promise.all([move(one, 'b1'), move(two, 'b1')]);
    expect(copies()).toHaveLength(1);
  });
});

it('a browser with no Web Locks: what another tab began meanwhile is not begun again', async () => {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  const one = await signedInLoad();
  const two = await signedInLoad({ beside: true });
  world().holds = (what) => what.startsWith('set spertcfd_projects');
  const first = move(two, 'b1', 'b2'); // on its way with the first, having looked at both
  await settle();
  const second = move(one, 'b2');
  await settle();
  world().release();
  await Promise.all([first, second]);
  expect([copies().length, copies('Other').length]).toEqual([1, 1]);
});

describe('when the offer opens by itself [T5]', () => {
  /** A page signed out, then signed in by its person. */
  async function signInHere(page: PageLoad): Promise<void> {
    accept();
    world().popup = () => person('u1');
    await page.signIn('google');
    await settle();
  }
  const touch = async (page: PageLoad) => {
    const from = (await page.writeTarget().loadProject('b2'))!;
    await page.writeTarget().saveProject({ ...from, name: 'Other, edited' }, from);
  };
  const isOpen = (page: PageLoad) => page.getSession().offer.open;

  it('for a project made or edited in this page while signed out; and the page then forgets', async () => {
    const page = await loadPage();
    await touch(page);
    page.patchSession({ dialogOpen: true });
    await signInHere(page);
    expect(page.getSession()).toMatchObject({ dialogOpen: false, offer: { open: true, firstVisit: false } });
    page.closeOffer();
    await page.signOutByChoice();
    await signInHere(page);
    expect(isOpen(page)).toBe(false);
    expect(offered(page)).toEqual(['Mine', 'Other, edited']);
  });

  it('for a project made in this page', async () => {
    const page = await loadPage();
    await page.writeTarget().createProject(aProject('b3', 'Made here'));
    await signInHere(page);
    expect(isOpen(page)).toBe(true);
  });

  it('not for what was here already, and not at a restore', async () => {
    const page = await loadPage();
    await signInHere(page);
    expect([isOpen(page), offered(page)]).toEqual([false, ['Mine', 'Other']]);
    expect(isOpen(await signedInLoad())).toBe(false);
  });

  it('for a hold of this account, counted or not; not once dismissed', async () => {
    held('d1', aProject('a1', 'Unsent'));
    localStorage.setItem('spertcfd-acct:boot', '1'); // no first visit
    const restored = await signedInLoad();
    expect([isOpen(restored), offered(restored)]).toEqual([false, ['Mine', 'Other', 'Unsent']]);
    await restored.signOutByChoice();
    const page = await loadPage();
    await signInHere(page);
    expect(isOpen(page)).toBe(true);
    page.dismissCounted();
    page.closeOffer();
    await page.signOutByChoice();
    await signInHere(page);
    expect(isOpen(page)).toBe(false);
    expect(offered(page)).toContain('Unsent');
  });

  describe('once, for a browser that was signed in and local', () => {
    const before = () => {
      localStorage.clear();
      putInBrowser(mine);
      accept();
      localStorage.setItem('spertcfd-storage-mode', 'local');
      world().currentUser = person('u1');
    };
    it('with the first-visit words; and never again', async () => {
      before();
      expect((await loadPage()).getSession().offer).toMatchObject({ open: true, firstVisit: true });
      expect(isOpen(await loadPage())).toBe(false);
    });
    it('used up, though it had nothing to offer', async () => {
      before();
      localStorage.removeItem('cfd-lab');
      expect(isOpen(await loadPage())).toBe(false);
      putInBrowser(mine);
      const next = await loadPage();
      expect([isOpen(next), offered(next)]).toEqual([false, ['Mine']]);
    });
    it('an invitation puts it off to the next sign-in', async () => {
      before();
      sessionStorage.setItem('spert:pendingInviteToken', 'tok');
      const page = await loadPage();
      window.dispatchEvent(new Event('spert:invite-claim-settled'));
      await settle();
      expect(isOpen(page)).toBe(false);
      sessionStorage.clear();
      expect(isOpen(await loadPage())).toBe(true);
    });
    it('never for a browser that was on Cloud', async () => {
      before();
      localStorage.setItem('spertcfd-storage-mode', 'cloud');
      expect(isOpen(await loadPage())).toBe(false);
    });
  });

  it('an invitation’s answer shows first; with none, 30 s', async () => {
    sessionStorage.setItem('spert:pendingInviteToken', 'tok');
    const page = await loadPage();
    await touch(page);
    await signInHere(page);
    expect(isOpen(page)).toBe(false);
    window.dispatchEvent(new Event('spert:invite-claim-settled'));
    await settle();
    expect(isOpen(page)).toBe(true);

    page.closeOffer();
    sessionStorage.setItem('spert:pendingInviteToken', 'tok');
    await page.signOutByChoice(true);
    await touch(page);
    vi.useFakeTimers();
    await signInHere(page);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(isOpen(page)).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(isOpen(page)).toBe(true);
  });

  it('never over what the person has open: a result stays until its Close', async () => {
    sessionStorage.setItem('spert:pendingInviteToken', 'tok');
    const page = await loadPage();
    await touch(page);
    await signInHere(page);
    const result = await move(page, 'b1');
    expect([result.moved.length, offered(page)]).toEqual([1, ['Other, edited']]);
    window.dispatchEvent(new Event('spert:invite-claim-settled'));
    await settle();
    expect(page.getSession().offer.result).toBe(result);
    await page.closeResult(false);
    expect([here(), isOpen(page)]).toEqual([null, false]);
  });
});

it('a copy "Keep Local Copy" made is recognised by its mark, though the account has changed since', async () => {
  recordKept(mine);
  putInAccount('u1', { ...mine, name: 'Renamed since' });
  expect(offered(await signedInLoad())).toEqual(['Other']);
});

it('a row with a write of this page still in it is no evidence that the account has the project', async () => {
  putInAccount('u1', mine);
  world().unconfirmed.add('b1');
  expect(offered(await signedInLoad())).toEqual(['Mine', 'Other']);
});
