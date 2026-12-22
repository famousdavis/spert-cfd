// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { waitToRunAgain } from '../cloud-transaction-wait';

/** The wait after `run`, with the dice at `random` and a last run that took `took` ms. */
async function waited(run: number, random: number, took = 0): Promise<number> {
  vi.spyOn(Math, 'random').mockReturnValue(random);
  const at = Date.now();
  let ms = -1;
  void waitToRunAgain(run, at - took).then(() => { ms = Date.now() - at; });
  await vi.advanceTimersByTimeAsync(20_000);
  return ms;
}

describe('the wait before a cloud transaction runs again is the SDK\'s own', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it.each([[1, 1000], [2, 1500], [3, 2250], [4, 3375]])('after run %i: %i ms, up to half more or less', async (run, base) => {
    expect(await waited(run, 0.5)).toBe(base);
    expect(await waited(run, 0)).toBe(Math.floor(base / 2));
    expect(await waited(run, 0.999_999)).toBe(Math.floor(base * 1.499_999));
  });

  it('less what the last run took, and never less than nothing; a clock set back adds nothing', async () => {
    expect(await waited(1, 0.5, 400)).toBe(600);
    expect(await waited(1, 0.5, 5000)).toBe(0);
    expect(await waited(1, 0.5, -5000)).toBe(1000);
  });
});
