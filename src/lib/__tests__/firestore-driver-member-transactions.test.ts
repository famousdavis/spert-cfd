// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// ACCT26 (U2, V1, V7): Leave, Remove and Change a role go through one helper, GanttApp's `runCloudTransaction`. One attempt a
// transaction (`maxAttempts: 1`), run again on the codes the SDK itself runs again, five in all. The SDK's own attempts are never used:
// with a sign-in that cannot be renewed they never answer (run on the real SDK: emu/tokop.ts). The waits have their own test.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ codes: [] as string[], reads: [] as string[], options: [] as unknown[], updates: [] as unknown[], waits: [] as number[] }));
const failure = (code: string) => Object.assign(new Error(`Firebase: Error (${code}).`), { code });

vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, col: string, id: string) => ({ col, id }),
  deleteField: () => 'DELETE',
  runTransaction: async (_db: unknown, fn: (tx: unknown) => Promise<unknown>, options?: unknown) => {
    h.options.push(options);
    let update: unknown;
    const result = await fn({
      get: async () => { const refused = h.reads.shift(); if (refused) throw failure(refused); return { exists: () => true, data: () => ({ owner: 'owner', members: { owner: 'owner', me: 'editor', ed: 'editor' } }) }; },
      update: (_ref: unknown, data: unknown) => { update = data; },
    });
    const code = h.codes.shift();
    if (code) throw failure(code);
    h.updates.push(update);
    return result;
  },
}));
vi.mock('../callables', () => ({}));
vi.mock('../cloud-transaction-wait', () => ({ waitToRunAgain: async (run: number) => { h.waits.push(run); } }));

import { createFirestoreDriver } from '../firestore-driver';

const db = {} as Parameters<typeof createFirestoreDriver>[1];
const operations = [
  ['Remove', () => createFirestoreDriver('owner', db).removeCollaborator('p1', 'ed'), { 'members.ed': 'DELETE' }],
  ['Change a role', () => createFirestoreDriver('owner', db).changeMemberRole('p1', 'ed', 'viewer'), { 'members.ed': 'viewer' }],
  ['Leave', () => createFirestoreDriver('me', db).leaveProject('p1'), { 'members.me': 'DELETE' }],
] as const;

const outcome = (act: () => Promise<void>): Promise<string> =>
  act().then(() => 'made', (err: { code?: string; message: string }) => err.code ?? err.message);

beforeEach(() => { h.codes = []; h.reads = []; h.options = []; h.updates = []; h.waits = []; });

describe.each(operations)('%s', (_name, act, written) => {
  it('one transaction, one attempt', async () => {
    expect(await outcome(act)).toBe('made');
    expect(h.options).toEqual([{ maxAttempts: 1 }]);
    expect(h.updates).toEqual([expect.objectContaining(written)]);
  });

  it.each(['aborted', 'failed-precondition', 'already-exists', 'cancelled', 'unknown', 'deadline-exceeded', 'resource-exhausted', 'internal', 'unavailable', 'unauthenticated'])('%s is tried again, and made', async (code) => {
    h.codes = [code, code, code, code];
    expect(await outcome(act)).toBe('made');
    expect(h.options).toEqual(Array(5).fill({ maxAttempts: 1 }));
    expect(h.waits).toEqual([1, 2, 3, 4]);
    expect(h.updates).toHaveLength(1);
  });

  it('five in all: then it says so', async () => {
    h.codes = Array(9).fill('failed-precondition');
    expect(await outcome(act)).toBe('failed-precondition');
    expect(h.options).toHaveLength(5);
  });

  it.each(['auth/network-request-failed', 'auth/internal-error', 'permission-denied', 'invalid-argument'])('%s is answered at once, and not tried again', async (code) => {
    h.codes = [code];
    expect(await outcome(act)).toBe(code);
    expect(h.options).toHaveLength(1);
    expect(h.updates).toEqual([]);
  });
});

describe('A Leave that landed, its answer lost (V7)', () => {
  const leave = () => createFirestoreDriver('me', db).leaveProject('p1');
  it('a later run that may not read the project: the Leave was made', async () => {
    h.codes = ['unavailable']; h.reads = ['', 'permission-denied'];
    expect(await outcome(leave)).toBe('made');
    expect(h.options).toHaveLength(2);
  });
  it('the same after contention between: made', async () => {
    h.codes = ['unavailable', 'aborted']; h.reads = ['', '', 'permission-denied'];
    expect(await outcome(leave)).toBe('made');
  });
  it('a later run refused at its COMMIT: not made', async () => {
    h.codes = ['unavailable', 'permission-denied'];
    expect(await outcome(leave)).toBe('permission-denied');
  });
  it('a first run that may not read it: not made', async () => {
    h.reads = ['permission-denied'];
    expect(await outcome(leave)).toBe('permission-denied');
  });
  it('a first run that never handed the Leave over, then one that may not read: not made', async () => {
    h.reads = ['unavailable', 'permission-denied'];
    expect(await outcome(leave)).toBe('permission-denied');
  });
  it('it never landed, and no later run can read the project (the connection stays down): not made', async () => {
    h.codes = ['unavailable']; h.reads = ['', 'unavailable', 'unavailable', 'unavailable', 'unavailable'];
    expect(await outcome(leave)).toBe('unavailable');
    expect(h.options).toHaveLength(5);
    expect(h.updates).toEqual([]);
  });
  it('a Remove or a role change says what the account said', async () => {
    for (const [, act] of operations.slice(0, 2)) {
      h.codes = ['unavailable']; h.reads = ['', 'permission-denied'];
      expect(await outcome(act)).toBe('permission-denied');
    }
  });
});
