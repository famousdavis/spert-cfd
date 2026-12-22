// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// A Delete the rules refuse may have been made: its first answer was lost, and the SDK sent it again. The driver then asks
// the account, by a transaction: `getDocFromServer` would answer with the open listener's own view (measured, ACCT26).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async () => {
  const { firestore } = await import('./fake-account');
  return { ...firestore, getDocFromServer: vi.fn(firestore.getDocFromServer) };
});
vi.mock('@/lib/callables', () => ({}));

import { getDocFromServer } from 'firebase/firestore';
import { CloudPage, coded, watch } from './cloud-page';
import { fakeLocalStorage } from './fake-account';

let page: CloudPage;
beforeEach(async () => {
  vi.useFakeTimers();
  fakeLocalStorage();
  page = await new CloudPage().open();
  vi.mocked(getDocFromServer).mockClear();
});
afterEach(() => {
  page.driver.cancelPendingSaves();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Delete the project; the server refuses with `code`, and answers each question after it with `answer` ('' well). */
async function refusedDelete(code: string, answer: string) {
  const deleted = watch(page.driver.deleteProject('p'));
  const asked = page.answers(Array(9).fill(answer && `at-read:${answer}`));
  page.account.deletes[0].reject(coded(code));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(getDocFromServer).not.toHaveBeenCalled();
  return { answer: deleted.v, asked: asked.length, orderWrites: page.account.settings };
}

it('made: the project leaves the order, by one write', async () => {
  const deleted = watch(page.driver.deleteProject('p'));
  page.account.deletes[0].resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect([deleted.v, page.account.settings, page.account.attempts]).toEqual(['resolved', [{ projectOrder: { remove: 'p' } }], 0]);
});

it('refused, and the read is refused too (a member may read what is there): it is gone, the Delete was made', async () => {
  expect(await refusedDelete('permission-denied', 'permission-denied')).toEqual({
    answer: 'resolved', asked: 1, orderWrites: [{ projectOrder: { remove: 'p' } }],
  });
});

it('refused, and the project is there: the Delete is refused, and the order is not written', async () => {
  expect(await refusedDelete('permission-denied', '')).toEqual({ answer: 'rejected:permission-denied', asked: 1, orderWrites: [] });
});

it('refused, and the account does not answer, five times: the Delete is refused, and the order is not written', async () => {
  expect(await refusedDelete('permission-denied', 'unavailable')).toEqual({ answer: 'rejected:permission-denied', asked: 5, orderWrites: [] });
});

it('any other failure is not looked at', async () => {
  expect(await refusedDelete('unavailable', '')).toEqual({ answer: 'rejected:unavailable', asked: 0, orderWrites: [] });
});
