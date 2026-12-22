// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The loss ACCT26's v0.27.0 was made to end (its item 0). Two people, one
 * project: Ana adds a day, and Ben, whose page has not heard of it, adds
 * another. Until v0.26.1 Ben's save wrote the list of days his page held, and
 * Ana's day was gone. Either half of the cure alone still loses:
 *
 *  1. a delivery must not take Ben's unsent day off his screen, or his next
 *     edit is made without it;
 *  2. his save must be made on the account's days as they are when it arrives.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async () => (await import('./fake-account')).firestore);
vi.mock('@/lib/callables', () => ({}));

import type { Snapshot } from '@/types';
import { CloudPage } from './cloud-page';
import { fakeLocalStorage, settle } from './fake-account';

const day = (d: string, count: number): Snapshot => ({ date: `2026-12-0${d}`, counts: { s1: count } });
const cells = (p: { snapshots: unknown }) =>
  (p.snapshots as Snapshot[]).map((s) => `${s.date.slice(-1)}=${s.counts.s1}`).sort().join(' ');

let ben: CloudPage;
const benAdds = (d: string) => ben.edits({ snapshots: [...ben.shown.snapshots, day(d, Number(d))] });
const anaAddsDay2 = () => ben.collaborator({ snapshots: [...(ben.account.doc!.snapshots as Snapshot[]), day('2', 2)] });

beforeEach(async () => {
  vi.useFakeTimers();
  fakeLocalStorage();
  ben = await new CloudPage().open();
  ben.answers([]);
});
afterEach(() => {
  ben.driver.cancelPendingSaves();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('item 0: nobody loses a day', () => {
  it("half 1: Ana's day arrives while Ben's is unsent: his screen has both, and so has the account, after his next edit too", async () => {
    benAdds('3');
    await settle();
    anaAddsDay2();
    await ben.hears();
    expect(cells(ben.shown)).toBe('1=1 2=2 3=3');
    benAdds('4');
    await vi.advanceTimersByTimeAsync(1000);
    expect(cells(ben.account.doc as never)).toBe('1=1 2=2 3=3 4=4');
    expect(ben.named).toEqual([]);
  });

  it("half 2: Ben's save arrives before he has heard of Ana's day: the account keeps it, and so does his next edit", async () => {
    benAdds('3');
    anaAddsDay2();
    await vi.advanceTimersByTimeAsync(1000);
    expect(cells(ben.account.doc as never)).toBe('1=1 2=2 3=3');
    await ben.hears();
    expect(cells(ben.shown)).toBe('1=1 2=2 3=3');
    benAdds('4');
    await vi.advanceTimersByTimeAsync(1000);
    expect(cells(ben.account.doc as never)).toBe('1=1 2=2 3=3 4=4');
    expect(ben.named).toEqual([]);
  });
});
