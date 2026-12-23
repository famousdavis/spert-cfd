// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// What each failure of a save does to it: waited for and sent again, for how long, or given up by name. The real driver
// over the fake account; the waits are the driver's own timers, on a fake clock.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async () => (await import('./fake-account')).firestore);
vi.mock('@/lib/callables', () => ({}));

import { CloudPage, coded, watch } from './cloud-page';
import { fakeLocalStorage, holdKeys, settle } from './fake-account';

const DAY = 100_000;
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const gaps = (at: number[]) => at.slice(1).map((t, i) => t - at[i]);
const times = (n: number, code: string) => Array<string>(n).fill(code);

let page: CloudPage;
beforeEach(async () => {
  vi.useFakeTimers();
  fakeLocalStorage();
  page = await new CloudPage().open();
});
afterEach(() => {
  page.driver.cancelPendingSaves();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a save that fails', () => {
  it('contention: 60 in a row are not a give-up; 50 ms more each time, 2 s at most; unsent, and held, while it waits', async () => {
    const at = page.answers(times(60, 'failed-precondition'));
    const save = page.edits({ name: 'B' });
    await wait(20_000);
    expect(page.driver.isUnsent('p')).toBe(true);
    expect(page.driver.closeHold()).toBe(1);
    expect(save.v).toBe('pending');
    await wait(200_000);
    expect(at).toHaveLength(61);
    expect(gaps(at).slice(0, 3)).toEqual([50, 100, 150]);
    expect(Math.max(...gaps(at))).toBe(2000);
    expect([page.named, save.v, page.account.doc!.name]).toEqual([[], 'resolved', 'B']);
  });

  it("contention leaves the next attempt a first one: a collaborator's newer name gives way, and nobody is told", async () => {
    page.answers(['aborted']);
    page.edits({ name: 'B' });
    await wait(210);
    page.collaborator({ name: 'C' });
    await wait(1000);
    expect([page.account.doc!.name, page.named]).toEqual(['B', []]);
  });

  it('contention after an unanswered attempt leaves the next one late', async () => {
    page.answers(['at-read:unavailable', 'aborted']);
    page.edits({ name: 'B' });
    await wait(210);
    page.collaborator({ name: 'C' });
    await wait(10_000);
    expect([page.account.doc!.name, page.named]).toEqual(['C', ['both-changed:name']]);
  });

  it('five of any other code in a row give the save up; after four it lands', async () => {
    page.answers([...times(4, 'internal'), '', ...times(5, 'internal')]);
    const first = page.edits({ name: 'B' });
    await wait(DAY);
    expect(first.v).toBe('resolved');
    const second = page.edits({ name: 'D' });
    await wait(DAY);
    expect(second.v).toBe('rejected:internal');
    expect(page.named).toEqual(['internal:the save']);
    expect([page.shown.name, page.driver.isUnsent('p')]).toEqual(['B', false]);
  });

  it('the five are counted one kind at a time: four of any other code after twelve unreached give nothing up', async () => {
    page.answers([...times(12, 'unavailable'), ...times(4, 'internal')]);
    const save = page.edits({ name: 'B' });
    await wait(6 * DAY);
    expect([save.v, page.named, page.account.doc!.name]).toEqual(['resolved', [], 'B']);
  });

  it.each(['unavailable', 'cancelled', 'unauthenticated', 'auth/network-request-failed', 'auth/internal-error'])(
    '%s: the account was not reached; twelve in a row give nothing up, 2 s, 4 s ... 30 s apart, and the next attempt is late',
    async (code) => {
      const at = page.answers(times(12, `at-read:${code}`));
      const save = page.edits({ name: 'B' });
      await wait(DAY);
      expect([page.driver.isUnsent('p'), page.shown.name, page.driver.closeHold()]).toEqual([true, 'B', 1]);
      expect(gaps(at).slice(0, 6)).toEqual([2000, 4000, 8000, 16_000, 30_000, 30_000].slice(0, gaps(at).length));
      page.collaborator({ name: 'C' });
      await wait(4 * DAY);
      expect(at).toHaveLength(13);
      expect([page.account.doc!.name, page.shown.name, page.named, save.v]).toEqual(['C', 'C', ['both-changed:name'], 'resolved']);
    },
  );

  it.each(['permission-denied', 'not-found', 'invalid-argument', 'out-of-range', 'unimplemented', 'data-loss'])(
    '%s: given up at once, by name; nothing is unsent and nothing can be held',
    async (code) => {
      page.answers([code]);
      const save = page.edits({ name: 'B' });
      await wait(300);
      expect([save.v, page.named]).toEqual([`rejected:${code}`, [`${code}:the save`]]);
      expect([page.driver.isUnsent(), page.driver.closeHold(), page.shown.name]).toEqual([false, 0, 'A']);
    },
  );

  it('a save given up leaves the hold a close wrote for it', async () => {
    page.renames('B');
    await wait(0);
    expect(page.driver.closeHold()).toBe(1);
    await page.account.step('refused');
    await page.account.run();
    expect(page.named).toEqual(['permission-denied:the save']);
    expect(holdKeys()).toHaveLength(1);
  });

  it('after five of any other code, what was given since has five tries of its own', async () => {
    page.renames('B');
    await wait(0);
    for (let i = 0; i < 4; i++) {
      await page.account.step('odd-code');
      await wait(31_000);
    }
    await page.account.step('ok');
    const later = page.types(5);
    await page.account.step('odd-code');
    expect(page.named).toEqual(['internal:the save']);
    expect(page.account.tx).not.toBeNull(); // sent at once
    await page.account.step('odd-code');
    expect([later.v, page.driver.isUnsent('p'), page.named.length]).toEqual(['pending', true, 1]);
    await wait(2000);
    await page.account.run();
    expect([later.v, page.account.doc!.name, page.account.doc!.snapshots[0].counts.s1]).toEqual(['resolved', 'A', 5]);
  });

  it('an edit made while a retry waits goes with the retry, at its time', async () => {
    page.renames('B');
    await wait(0);
    await page.account.step('offline');
    await wait(1000);
    page.types(5);
    await wait(999);
    expect([page.account.attempts, page.account.tx]).toEqual([1, null]);
    await wait(1);
    expect(page.account.attempts).toBe(2);
    await page.account.run();
    expect([page.account.doc!.name, page.account.doc!.snapshots[0].counts.s1]).toEqual(['B', 5]);
  });
});

describe('while a Leave or a Delete is out, nothing of the project is sent', () => {
  it.each([[true, 'made, the change is dropped'], [false, 'refused, it is sent']])('a Leave (%s: %s)', async (made) => {
    page.edits({ name: 'B' });
    const left = watch(page.driver.leaveProject('p'));
    await wait(5000);
    expect(page.account.attempts).toBe(1); // the Leave's own
    page.answers([]); // whatever starts from here
    if (made) await page.account.run();
    else await page.account.failWith('auth/network-request-failed');
    await wait(5000);
    expect(left.v).toBe(made ? 'resolved' : 'rejected:auth/network-request-failed');
    expect(page.account.attempts).toBe(made ? 1 : 2);
    expect([page.account.doc!.name, page.driver.isUnsent(), page.named]).toEqual([made ? 'A' : 'B', false, []]);
    expect(page.account.doc!.members).toEqual(made ? { o: 'owner' } : { o: 'owner', u: 'editor' });
  });

  it('a Leave that meets contention is tried again, five times at most', async () => {
    const first = watch(page.driver.leaveProject('p'));
    await settle();
    await page.account.failWith('aborted');
    await wait(8000); // the SDK's own waits between runs
    expect(first.v).toBe('pending');
    await page.account.run();
    expect(first.v).toBe('resolved');
    page.account.doc!.members.u = 'editor';
    const second = watch(page.driver.leaveProject('p'));
    for (let i = 0; i < 5; i++) {
      await settle();
      expect(second.v).toBe('pending');
      await page.account.failWith('aborted');
      await wait(8000);
    }
    expect([second.v, page.account.tx]).toEqual(['rejected:aborted', null]);
  });

  it.each([[true, 'made, the change goes, and nothing is sent or named'], [false, 'refused, the change is sent']])('a Delete (%s: %s)', async (made) => {
    const save = page.edits({ name: 'B' });
    const deleted = watch(page.driver.deleteProject('p'));
    await wait(5000);
    expect([page.account.attempts, page.driver.isUnsent('p')]).toEqual([0, true]);
    page.answers([]);
    if (made) page.account.deletes[0].resolve();
    else page.account.deletes[0].reject(coded('unavailable'));
    await wait(5000);
    expect(deleted.v).toBe(made ? 'resolved' : 'rejected:unavailable');
    expect([page.account.attempts, page.account.doc!.name]).toEqual(made ? [0, 'A'] : [1, 'B']);
    expect([page.named, save.v, page.driver.isUnsent()]).toEqual([[], 'resolved', false]);
  });

  it('an attempt out when the Delete is made names nothing', async () => {
    page.edits({ name: 'B' });
    await wait(210);
    await page.account.step('ok');
    const deleted = watch(page.driver.deleteProject('p'));
    page.account.deletes[0].resolve();
    await settle();
    await page.account.failWith('permission-denied');
    await wait(5000);
    expect([deleted.v, page.named, page.driver.isUnsent(), page.account.tx]).toEqual(['resolved', [], false, null]);
  });

  it('an attempt refused while the Delete is out names nothing; the Delete refused, the change is sent', async () => {
    const save = page.edits({ name: 'B' });
    await wait(210);
    await page.account.step('ok');
    const deleted = watch(page.driver.deleteProject('p'));
    await page.account.failWith('permission-denied');
    await wait(100);
    expect([page.named, page.driver.isUnsent('p')]).toEqual([[], true]);
    page.answers([]); // the refusal is looked at, by a transaction: the project is there
    page.account.deletes[0].reject(coded('permission-denied'));
    await wait(3000);
    expect([deleted.v, save.v]).toEqual(['rejected:permission-denied', 'resolved']);
    expect([page.account.doc!.name, page.named]).toEqual(['B', []]);
  });
});

describe('a close and an ending', () => {
  it('a close, the change taken back while its attempt is out, a second close: no old hold is left', async () => {
    page.edits({ name: 'B' });
    await wait(210);
    await page.account.step('ok');
    expect(page.driver.closeHold()).toBe(1);
    page.edits({ name: 'A' });
    // Handed over, "B" may be on the account: until the answer, going back to "A" is a change too.
    expect(page.driver.isUnsent('p')).toBe(true);
    await page.account.failWith('aborted');
    expect(page.driver.isUnsent('p')).toBe(false);
    expect([page.driver.closeHold(), holdKeys()]).toEqual([0, []]);
  });

  it('a change taken back before its attempt handed it over is no change: a second close drops the hold of the first', async () => {
    page.edits({ name: 'B' });
    await wait(210); // the attempt has started, and has read nothing
    expect(page.driver.closeHold()).toBe(1);
    page.edits({ name: 'A' });
    expect([page.driver.isUnsent('p'), page.driver.closeHold(), holdKeys()]).toEqual([false, 0, []]);
  });

  it('after an ending nothing is sent and nothing is named: not an edit given since, not for an attempt that was out', async () => {
    page.edits({ name: 'B' });
    await wait(210);
    expect(page.driver.endSession('keep')).toEqual({ held: ['p'], notHeld: [] });
    await page.account.failWith('permission-denied');
    page.edits({ name: 'C' });
    await wait(60_000);
    expect([page.account.attempts, page.named, page.account.doc!.name]).toEqual([1, [], 'A']);
    expect(holdKeys()).toHaveLength(1);
  });

  it("an ending the person chose to make anyway keeps no hold of this session's", async () => {
    page.edits({ name: 'B' });
    expect(page.driver.closeHold()).toBe(1);
    expect(page.driver.endSession('anyway')).toEqual({ held: [], notHeld: [] });
    expect(holdKeys()).toEqual([]);
  });
});
