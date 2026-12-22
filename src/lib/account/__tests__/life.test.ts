// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ENDED, NO_ANSWER, currentLife, nextLife, within } from '../life';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('a wait gives the answer, or its refusal', async () => {
  const life = nextLife();
  await expect(within(life, Promise.resolve(3), 100)).resolves.toBe(3);
  await expect(within(life, Promise.reject(new Error('no')), 100)).rejects.toThrow('no');
});

it('an answer that comes as the session ends is no answer; nor is a refusal', async () => {
  for (const answer of [Promise.resolve(3), Promise.reject(new Error('no'))]) {
    const wait = within(nextLife(), answer, 100);
    nextLife();
    await expect(wait).rejects.toMatchObject({ code: ENDED });
  }
});

it('no answer: the end of the session, or the time, whichever is first', async () => {
  const never = new Promise(() => {});
  const life = nextLife();
  const waits = [within(life, never, 100), within(life, never, 300)].map((w) => w.catch((err: { code: string }) => err.code));
  await vi.advanceTimersByTimeAsync(100);
  nextLife();
  expect(await Promise.all(waits)).toEqual([NO_ANSWER, ENDED]);
  expect([life.live(), currentLife().live()]).toEqual([false, true]);
});
