// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// What the page shows between its own saves and what the listener brings, and what a check of the account makes of the
// next save. The real driver over the fake account.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async () => (await import('./fake-account')).firestore);
vi.mock('@/lib/callables', () => ({}));

import type { Project } from '@/types';
import { applyChanges, noteFile, type Changes } from '@/lib/changes';
import { CloudPage, countOf, days, storedProject, watch } from './cloud-page';
import { clone, fakeLocalStorage, settle } from './fake-account';

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Consecutive repeats once. */
const steps = (names: string[]) => names.filter((x, i) => x !== names[i - 1]);

beforeEach(() => {
  vi.useFakeTimers();
  fakeLocalStorage();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  page?.driver.cancelPendingSaves();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
let page: CloudPage;

/** A rename, saved; the listener has not brought it yet. */
async function savedRename(name: string): Promise<void> {
  page.renames(name);
  await wait(0);
  await page.account.run();
  expect(page.shown.name).toBe(name);
}

describe('the version this page read or wrote is ahead until the listener brings it', () => {
  beforeEach(async () => { page = await new CloudPage().open(); });

  it("an ordinary save, its echo, then a collaborator's: one transaction, the save's own", async () => {
    await savedRename('B');
    await page.hears();
    page.collaborator({ name: 'C' });
    await page.hears();
    expect([page.shown.name, page.account.attempts]).toEqual(['C', 1]);
  });

  it("an older delivery after the save's answer never reaches the screen: one read; and one more for a version the listener skipped to", async () => {
    page.collaborator({ name: 'OLD' }); // on its way
    await savedRename('B');
    await page.hears(true);
    expect(page.shown.name).toBe('B');
    await page.account.run();
    expect(page.account.attempts).toBe(2);
    page.skipped(); // the listener never brings our own version
    page.collaborator({ name: 'C' });
    await page.hears();
    expect(page.shown.name).toBe('B');
    await page.account.run();
    expect([page.shown.name, page.account.attempts]).toEqual(['C', 3]);
    page.collaborator({ name: 'D' });
    await page.hears();
    expect([page.shown.name, page.account.attempts]).toEqual(['D', 3]);
    expect(steps(page.seen)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('a read that fails is tried again until it answers', async () => {
    await savedRename('B');
    page.skipped();
    page.collaborator({ name: 'C' });
    await page.hears();
    for (let i = 0; i < 3; i++) {
      await page.account.step('offline');
      expect(page.shown.name).toBe('B');
      await wait(31_000);
    }
    await page.account.run();
    expect([page.shown.name, page.account.attempts, vi.getTimerCount()]).toEqual(['C', 5, 0]);
  });

  it('a load after the answer, before the listener brings it, shows the save', async () => {
    await savedRename('B');
    expect((await page.driver.loadProject('p'))!.name).toBe('B');
    expect(page.shown.name).toBe('B');
  });

  it('a save refused with an older delivery waiting shows no older version; the account is asked', async () => {
    page.collaborator({ name: 'OLD' });
    await savedRename('B');
    page.types(5);
    await page.hears(true);
    expect(page.account.tx).toBeNull();
    await wait(200);
    await page.account.step('refused');
    expect(page.named).toEqual(['permission-denied:the save']);
    expect(page.shown.name).toBe('B');
    await page.account.run();
    expect(page.shown.name).toBe('B');
    expect(page.seen).not.toContain('OLD');
  });
});

it('a listener that first brings a version older than the one loaded does not take the screen back', async () => {
  page = new CloudPage();
  const old = clone(page.account.doc!);
  page.collaborator({ name: 'B' });
  expect((await page.load()).name).toBe('B');
  await page.open(false);
  page.account.deliveries = [old, clone(page.account.doc!)];
  await page.hears(true);
  await page.account.run();
  await page.hears();
  await page.account.run();
  expect(page.seen.length).toBeGreaterThan(0);
  expect(steps(page.seen)).toEqual(['B']);
});

describe('a check of the account that goes unanswered makes the next save late', () => {
  const settings = { ...storedProject().settings, showWipWarnings: false };
  /** After our own save, a delivery that is not it: the driver asks, and the network is gone. */
  async function checkUnanswered(): Promise<void> {
    await savedRename('B');
    page.skipped();
    page.collaborator({ settings });
    await page.hears();
    expect(page.account.tx).not.toBeNull();
    await page.account.step('offline');
  }
  beforeEach(async () => { page = await new CloudPage().open(); });

  it.each([[false, ''], [true, ', after an edit made and taken back']])(
    'the person then types 5 where a collaborator typed 9 (%s%s): the 9 stays, by name',
    async (back) => {
      await checkUnanswered();
      page.collaborator({ snapshots: days(9) });
      page.skipped();
      if (back) {
        page.types(3);
        await settle();
        page.types(1);
        await settle();
      }
      const save = page.types(5);
      await settle();
      expect(countOf(page.shown)).toBe(5);
      await wait(2000);
      await page.account.run();
      await wait(30_000);
      await page.account.run();
      expect([countOf(page.account.doc!), countOf(page.shown), save.v]).toEqual([9, 9, 'resolved']);
      expect(page.named).toEqual(['both-changed:day 2026-12-01 s1']);
    },
  );

  it('answered, it makes what follows a first attempt again', async () => {
    await checkUnanswered();
    await wait(2000);
    await page.account.run();
    page.collaborator({ snapshots: days(9) });
    page.skipped();
    page.types(5);
    await wait(200);
    await page.account.run();
    expect([countOf(page.account.doc!), page.named]).toEqual([5, []]);
  });

  it('an unanswered change taken back leaves nothing late', async () => {
    page.types(5);
    await wait(200);
    await page.account.step('offline');
    page.types(1);
    await settle();
    expect([page.driver.isUnsent('p'), vi.getTimerCount()]).toEqual([false, 0]);
    page.collaborator({ snapshots: days(9) });
    page.skipped();
    page.types(7);
    await wait(200);
    await page.account.run();
    expect([countOf(page.account.doc!), page.named]).toEqual([7, []]);
  });

  it('and the awaited version then arrives by itself: nothing is left to check, and one more change is judged late, by name', async () => {
    page.collaborator({ settings }); // on its way, then our own
    await savedRename('B');
    await page.hears(true);
    await page.account.step('offline');
    await page.hears(true);
    expect(page.account.deliveries).toEqual([]);
    await wait(600_000);
    expect([page.account.tx, vi.getTimerCount()]).toEqual([null, 0]);
    const against = async (mine: number, theirs: number) => {
      page.types(mine);
      page.collaborator({ snapshots: days(theirs) });
      page.skipped();
      await wait(200);
      await page.account.run();
      return [countOf(page.account.doc!), page.named.length];
    };
    expect(await against(5, 9)).toEqual([9, 1]);
    expect(await against(6, 10)).toEqual([6, 1]);
  });
});

describe('a read that ends for good judges nothing: the delivery it was to judge is shown, and nothing waits', () => {
  // The page loads A; the account goes to B before the listener is heard: B is to be judged.
  beforeEach(async () => {
    page = new CloudPage();
    await page.load();
    await page.open(false);
    await theirs('B');
    expect([page.shown.name, page.account.attempts]).toEqual(['A', 1]);
  });
  const theirs = async (name: string) => {
    page.collaborator({ name });
    await page.hears();
  };
  const refuseAll = async () => {
    for (let i = 0; page.account.tx; i++) {
      if (i > 30) throw new Error('it never stops asking');
      await page.account.step('refused');
    }
  };

  it.each([['at the read', false], ['at its commit', true]])('refused %s: later deliveries need no read', async (_at, commit) => {
    if (commit) await page.account.step('ok');
    await page.account.step('refused');
    expect(page.shown.name).toBe('B');
    await theirs('C');
    expect(page.shown.name).toBe('C');
    await theirs('D');
    await wait(60_000);
    expect(page.seen).toEqual(['A', 'B', 'C', 'D']);
    expect([page.account.attempts, page.named, page.driver.isUnsent('p'), vi.getTimerCount()]).toEqual([1, [], false, 0]);
  });

  it('a delivery that comes while the read is out is the one shown', async () => {
    await theirs('C');
    await theirs('D');
    expect([page.shown.name, page.account.attempts]).toEqual(['A', 1]);
    await page.account.step('refused');
    expect([page.shown.name, page.account.attempts, page.named]).toEqual(['D', 1, []]);
  });

  it('five of any other code in a row end it too', async () => {
    for (let i = 0; i < 5; i++) {
      expect(page.shown.name).toBe('A');
      expect(page.account.tx).not.toBeNull();
      await page.account.step('odd-code');
      await wait(31_000);
    }
    expect([page.shown.name, page.account.attempts, page.named, vi.getTimerCount()]).toEqual(['B', 5, [], 0]);
  });

  it('an edit made while the refused read was out goes on what is shown now, and is sent', async () => {
    const save = page.types(7);
    await page.account.step('refused');
    expect([page.shown.name, countOf(page.shown), page.named]).toEqual(['B', 7, []]);
    await page.account.run();
    expect([page.account.doc!.name, countOf(page.account.doc!), save.v]).toEqual(['B', 7, 'resolved']);
  });

  it("a save refused, then the read of what came meanwhile: named once, for the save; the account's version is shown", async () => {
    await page.account.step('refused');
    const save = page.edits({ name: 'MINE' });
    await wait(210);
    await page.account.step('refused');
    expect([save.v, page.named.length]).toEqual(['rejected:permission-denied', 1]);
    await refuseAll();
    expect([page.shown.name, page.named.length]).toEqual(['B', 1]);
    await theirs('C');
    expect(page.shown.name).toBe('C');
  });

  it.each([['before', true], ['after', false]])('access lost, the listener told %s the read is refused: nothing at all is shown after it, and nothing is named', async (_when, first) => {
    if (!first) await page.account.step('refused');
    page.account.revoke();
    await settle();
    const heard = page.seen.length;
    if (first) {
      await page.account.step('refused');
      expect(page.seen).not.toContain('B');
    }
    page.collaborator({ name: 'SECRET' });
    await wait(60_000);
    await refuseAll();
    expect(page.seen).toHaveLength(heard);
    expect([page.named, page.account.attempts, page.driver.isUnsent('p')]).toEqual([[], 1, false]);
  });

  it('access lost while a read waits to be tried again: it is not tried, and nothing at all is shown', async () => {
    await page.account.step('offline');
    const heard = page.seen.length;
    page.account.revoke();
    await settle();
    await wait(120_000);
    expect(page.seen).toHaveLength(heard);
    expect([page.account.attempts, page.named, vi.getTimerCount()]).toEqual([1, [], 0]);
  });
});

describe('access lost while something of this page is unsent: nothing of the project is shown again [§5.5]', () => {
  beforeEach(async () => { page = await new CloudPage().open(); });
  /** The listener is refused. Returns how many times the page has been given the project by then. */
  const lost = async () => {
    page.account.revoke();
    await settle();
    return page.seen.length;
  };

  it.each([
    ['waiting for its 200 ms', async () => {}, 'refused'],
    ['on its way, before its commit', async () => { await wait(200); }, 'refused'],
    ['on its way, at its commit', async () => { await wait(200); await page.account.step('ok'); }, 'refused'],
    ['waiting to be sent again', async () => { await wait(200); await page.account.step('offline'); }, 'refused'],
    ['landed, its answer on the way', async () => { await wait(200); await page.account.step('ok'); await page.account.step('ok'); }, 'ok'],
  ] as const)('a change %s', async (_when, until, then) => {
    const save = page.types(5);
    await until();
    const heard = await lost();
    for (let i = 0; i < 5; i++) {
      await wait(31_000);
      await page.account.run(then);
    }
    expect(page.seen).toHaveLength(heard);
    expect(save.v === 'resolved').toBe(then === 'ok');
    expect(page.named).toHaveLength(then === 'ok' ? 0 : 1);
    expect([page.driver.isUnsent('p'), vi.getTimerCount()]).toEqual([false, 0]);
  });

  it('a change given after it: refused, and named, and not shown', async () => {
    const heard = await lost();
    const save = page.types(5);
    await wait(200);
    await page.account.run('refused');
    expect([page.seen.length - heard, save.v, page.named.length]).toEqual([0, 'rejected:permission-denied', 1]);
  });

  it('asked for anew, it is shown again; and the one who asked before can go without ending that', async () => {
    const seen: string[] = [];
    const stop = page.driver.onProjectChange('p', (p) => { seen.push(p!.name); });
    await lost();
    await page.open();
    const heard = page.seen.length;
    stop();
    page.collaborator({ name: 'C' });
    await page.hears();
    expect([page.shown.name, page.seen.length - heard, seen]).toEqual(['C', 1, []]);
    page.types(5);
    expect(countOf(page.shown)).toBe(5);
  });
});

describe('the Projects list and the open project', () => {
  beforeEach(async () => { page = await new CloudPage().open(); });

  it('the list shows a rename that is not sent yet', async () => {
    page.renames('B');
    expect((await page.driver.loadProjectList()).map((x) => x.name)).toEqual(['B']);
  });

  it('with the project open, an older document in a list changes nothing in it', async () => {
    const old = clone(page.account.doc!);
    page.collaborator({ name: 'C' });
    await page.hears();
    expect(page.shown.name).toBe('C');
    const now = page.account.doc;
    page.account.doc = old; // what a list read answered just before
    await page.driver.loadProjectList();
    page.account.doc = now;
    page.types(5);
    await wait(200);
    await page.account.run();
    expect(steps(page.seen)).toEqual(['A', 'C']);
  });
});

describe('an import with Replace', () => {
  const file = (): Project => {
    const { owner: _owner, members: _members, ...content } = storedProject();
    return { ...content, id: 'p' } as Project;
  };

  it('keeps a setting this version does not know', () => {
    const changes: Changes = new Map();
    const { settings } = file();
    noteFile(changes, { ...file(), settings: { ...settings, showWipWarnings: false } });
    const stored = { ...storedProject(), settings: { ...settings, later: { x: 1 } } };
    expect(applyChanges('p', stored, changes).raw.settings).toEqual({ ...settings, showWipWarnings: false, later: { x: 1 } });
  });

  it('answers the saves it takes the place of; its own refusal is not theirs', async () => {
    page = await new CloudPage().open();
    const save = page.types(5);
    const replaced = watch(page.driver.replaceProject({ ...file(), name: 'F' }));
    await settle();
    expect([save.v, replaced.v]).toEqual(['resolved', 'pending']);
    await wait(0);
    await page.account.step('refused');
    expect([save.v, replaced.v]).toEqual(['resolved', 'rejected:permission-denied']);
  });
});
