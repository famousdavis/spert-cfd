// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Every cloud transaction but the save queue's own runs here (v0.27.0): what it asks of the SDK, what it runs again and
// after how long. GanttApp's test of the same helper (its v0.40.1), code unchanged.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Firestore } from 'firebase/firestore';

const sdk = vi.hoisted(() => ({ runTransaction: vi.fn() }));
vi.mock('firebase/firestore', () => sdk);

import { runCloudTransaction } from '../cloud-transaction';

const db = {} as Firestore;
const update = async () => 'done';
const coded = (code: string) => Object.assign(new Error(code), { code });
/** Every run fails with `error`. Resolves with what the caller is given, however long that takes. */
async function outcome(error: unknown) {
  sdk.runTransaction.mockImplementation(async () => { throw error; });
  const given = runCloudTransaction(db, update).catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(60_000);
  return given;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5); // the middle of each wait
  sdk.runTransaction.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('runCloudTransaction', () => {
  it('leaves the SDK one attempt, so it never asks whether to run a failure again', async () => {
    sdk.runTransaction.mockResolvedValue('done');
    await expect(runCloudTransaction(db, update)).resolves.toBe('done');
    expect(sdk.runTransaction.mock.calls).toEqual([[db, update, { maxAttempts: 1 }]]);
  });

  it.each([
    'aborted', 'failed-precondition', 'already-exists', 'cancelled', 'unknown', 'deadline-exceeded',
    'resource-exhausted', 'internal', 'unavailable', 'unauthenticated',
  ])('runs `%s` five times in all, as the SDK does, then rejects with it', async (code) => {
    const error = coded(code);
    expect(await outcome(error)).toBe(error);
    expect(sdk.runTransaction).toHaveBeenCalledTimes(5);
  });

  it.each([
    'auth/network-request-failed', 'auth/user-token-expired', 'permission-denied', 'not-found', 'invalid-argument',
    'out-of-range', 'unimplemented', 'data-loss',
  ])('rejects `%s` at once', async (code) => {
    const error = coded(code);
    expect(await outcome(error)).toBe(error);
    expect(sdk.runTransaction).toHaveBeenCalledTimes(1);
  });

  it('rejects at once what carries no code: the app\'s own refusals', async () => {
    const error = new Error('Only the project owner can remove members.');
    expect(await outcome(error)).toBe(error);
    expect(sdk.runTransaction).toHaveBeenCalledTimes(1);
  });

  it('waits as the SDK does between runs, and gives the answer of the run that succeeds', async () => {
    const at: number[] = [];
    const start = Date.now();
    sdk.runTransaction.mockImplementation(async () => {
      at.push(Date.now() - start);
      if (at.length < 5) throw coded('aborted');
      return 'landed';
    });
    const given = runCloudTransaction(db, update);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await given).toBe('landed');
    expect(at).toEqual([0, 1000, 2500, 4750, 8125]);
  });

  it('takes the time a run took off the wait after it, and spreads the wait by half either way', async () => {
    const run = (took: number, random: number) => async () => {
      const at: number[] = [];
      const start = Date.now();
      vi.mocked(Math.random).mockReturnValue(random);
      sdk.runTransaction.mockImplementation(async () => {
        at.push(Date.now() - start);
        await new Promise((r) => { setTimeout(r, took); });
        if (at.length < 2) throw coded('aborted');
      });
      const given = runCloudTransaction(db, update);
      await vi.advanceTimersByTimeAsync(60_000);
      await given;
      return at[1];
    };
    expect(await run(400, 0.5)()).toBe(1000);
    expect(await run(3000, 0.5)()).toBe(3001); // at once: a timer of 0 ms takes one
    expect(await run(0, 0)()).toBe(500);
    expect(await run(0, 0.999)()).toBe(1499);
  });

  it('waits no longer than usual when the clock was set back during a run', async () => {
    sdk.runTransaction
      .mockImplementationOnce(async () => {
        vi.setSystemTime(Date.now() - 600_000);
        throw coded('unavailable');
      })
      .mockResolvedValue('landed');
    const given = runCloudTransaction(db, update);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sdk.runTransaction).toHaveBeenCalledTimes(2);
    await expect(given).resolves.toBe('landed');
  });

  it('gives up at once when the instance was ended during a wait: the session is over', async () => {
    const ended = coded('failed-precondition');
    sdk.runTransaction
      .mockImplementationOnce(async () => { throw coded('unavailable'); })
      .mockImplementation(() => { throw ended; }); // the SDK throws this from the call itself
    const given = runCloudTransaction(db, update).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await given).toBe(ended);
    expect(sdk.runTransaction).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
