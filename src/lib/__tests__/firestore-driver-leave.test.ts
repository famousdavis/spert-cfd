// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// v0.25.7 (A-01): FirestoreDriver.leaveProject.
// - The write: a transaction that reads the project fresh, then exactly
//   `members.<uid>: deleteField()` and nothing else (the Leave rule refuses
//   any other affected key; no updatedAt).
// - Its own refusals: the owner FIELD (not the role), and a uid that is not
//   a key of `members`. Neither writes.
// - Unsent edits while the Leave is out: none is sent; dropped when the Leave
//   is made (an edit given meanwhile too), sent when it is refused (v0.27.0:
//   from the save queue; what a failed Leave is told and when it is made
//   without an answer is in firestore-driver-member-transactions.test.ts).
// The rules' side is on the emulator (emulator-tests/leave-project.test.ts).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Project } from '@/types';

const DELETE = { _deleteField: true };
const mockSetDoc = vi.fn().mockResolvedValue(undefined);
const mockDoc = vi.fn((_db: unknown, col: string, id: string) => ({ id, path: `${col}/${id}` }));
const tx = { get: vi.fn(), update: vi.fn(), set: vi.fn() };
// What the transaction's read sees, and how its commit ends.
let stored: { exists: boolean; data?: Record<string, unknown> } = { exists: true, data: {} };
let commit: () => Promise<void> = () => Promise.resolve();
// Lets a test act while the transaction is in flight.
let duringTx: () => void = () => {};
const mockRunTransaction = vi.fn(async (_db: unknown, fn: (t: typeof tx) => Promise<unknown>) => {
  const leaves = tx.update.mock.calls.length;
  const result = await fn(tx);
  if (tx.update.mock.calls.length === leaves) return result; // a save's transaction, not the Leave's
  duringTx();
  await commit();
  return result;
});

vi.mock('firebase/firestore', () => ({
  doc: (...args: Parameters<typeof mockDoc>) => mockDoc(...args),
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  setDoc: (...args: Parameters<typeof mockSetDoc>) => mockSetDoc(...args),
  deleteDoc: vi.fn(),
  getDoc: vi.fn(async () => ({ exists: () => false, data: () => null })),
  getDocFromCache: vi.fn(),
  getDocFromServer: vi.fn(),
  getDocs: vi.fn(),
  getDocsFromServer: vi.fn(),
  onSnapshot: vi.fn(),
  arrayUnion: vi.fn(),
  arrayRemove: vi.fn(),
  deleteField: () => DELETE,
  FieldPath: class {},
  runTransaction: (...args: Parameters<typeof mockRunTransaction>) => mockRunTransaction(...args),
}));

import { createFirestoreDriver } from '../firestore-driver';
import { LeaveRefusedError } from '../leave-project';

const UID = 'me';
const DB = {} as Parameters<typeof createFirestoreDriver>[1];

function project(name = 'Shared'): Project {
  return {
    id: 'p1',
    name,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    workflow: [],
    snapshots: [],
    settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  stored = { exists: true, data: { owner: 'them', members: { them: 'owner', [UID]: 'editor' } } };
  commit = () => Promise.resolve();
  duringTx = () => {};
  tx.get.mockImplementation(async () => ({ exists: () => stored.exists, data: () => stored.data }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('the Leave write', () => {
  it('reads the project in the transaction, then updates exactly members.<uid>: deleteField(), nothing else', async () => {
    const driver = createFirestoreDriver(UID, DB);
    await driver.leaveProject('p1');
    expect(mockRunTransaction).toHaveBeenCalledTimes(1);
    expect(tx.get).toHaveBeenCalledWith({ id: 'p1', path: 'spertcfd_projects/p1' });
    expect(tx.update).toHaveBeenCalledTimes(1);
    const [ref, data] = tx.update.mock.calls[0];
    expect(ref).toEqual({ id: 'p1', path: 'spertcfd_projects/p1' });
    expect(data).toStrictEqual({ [`members.${UID}`]: DELETE });
    expect(Object.keys(data)).toEqual([`members.${UID}`]);
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('a viewer leaves the same way', async () => {
    stored.data = { owner: 'them', members: { them: 'owner', [UID]: 'viewer' } };
    await createFirestoreDriver(UID, DB).leaveProject('p1');
    expect(tx.update.mock.calls[0][1]).toStrictEqual({ [`members.${UID}`]: DELETE });
  });

  it('someone given the role owner without being the owner field may leave (keyed on the field)', async () => {
    stored.data = { owner: 'them', members: { them: 'owner', [UID]: 'owner' } };
    await createFirestoreDriver(UID, DB).leaveProject('p1');
    expect(tx.update).toHaveBeenCalledTimes(1);
  });

  it('refuses the owner field, whatever its role, and writes nothing', async () => {
    stored.data = { owner: UID, members: { [UID]: 'editor', them: 'owner' } };
    const err = await createFirestoreDriver(UID, DB).leaveProject('p1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LeaveRefusedError);
    expect((err as LeaveRefusedError).kind).toBe('owner');
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('refuses a uid that is no longer a key of members, and a project that is gone, writing nothing', async () => {
    stored.data = { owner: 'them', members: { them: 'owner' } };
    const gone = await createFirestoreDriver(UID, DB).leaveProject('p1').catch((e: unknown) => e);
    expect((gone as LeaveRefusedError).kind).toBe('not-member');
    stored = { exists: false };
    const missing = await createFirestoreDriver(UID, DB).leaveProject('p1').catch((e: unknown) => e);
    expect((missing as LeaveRefusedError).kind).toBe('not-member');
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('a server refusal is passed on as it came', async () => {
    const denied = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    commit = () => Promise.reject(denied);
    await expect(createFirestoreDriver(UID, DB).leaveProject('p1')).rejects.toBe(denied);
  });
});

describe('unsent edits while a Leave is out', () => {
  const denied = () => Promise.reject(Object.assign(new Error('x'), { code: 'permission-denied' }));
  const rename = (driver: ReturnType<typeof createFirestoreDriver>, name: string, id = 'p1') =>
    driver.saveProject({ ...project(name), id }, { ...project(), id });
  const saves = () => tx.set.mock.calls.map(([ref, data]) => [ref.path, data.name]);

  beforeEach(() => vi.useFakeTimers());

  it('made: a waiting edit is dropped (resolved, never sent)', async () => {
    const driver = createFirestoreDriver(UID, DB);
    const saved = rename(driver, 'Edited');
    await driver.leaveProject('p1');
    await expect(saved).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves()).toEqual([]);
  });

  it('while it is out nothing is sent, however long it takes; an edit given meanwhile goes with the Leave too', async () => {
    const driver = createFirestoreDriver(UID, DB);
    void rename(driver, 'Edited');
    let land!: () => void;
    commit = () => new Promise((resolve) => { land = resolve; });
    const left = driver.leaveProject('p1');
    await vi.advanceTimersByTimeAsync(5000);
    const later = rename(driver, 'Renamed meanwhile');
    await vi.advanceTimersByTimeAsync(5000);
    expect(saves()).toEqual([]);
    expect(driver.isUnsent!('p1')).toBe(true);
    land();
    await left;
    await expect(later).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(5000);
    expect(saves()).toEqual([]);
    expect(driver.isUnsent!()).toBe(false);
  });

  it('refused: the waiting edit is sent, once', async () => {
    commit = denied;
    const driver = createFirestoreDriver(UID, DB);
    const saved = rename(driver, 'Edited');
    await expect(driver.leaveProject('p1')).rejects.toBeTruthy();
    await vi.advanceTimersByTimeAsync(250);
    await expect(saved).resolves.toBeUndefined();
    expect(saves()).toEqual([['spertcfd_projects/p1', 'Edited']]);
  });

  it('refused by its own check: the same', async () => {
    stored.data = { owner: UID, members: { [UID]: 'owner' } };
    const driver = createFirestoreDriver(UID, DB);
    void rename(driver, 'Edited');
    await expect(driver.leaveProject('p1')).rejects.toBeInstanceOf(LeaveRefusedError);
    await vi.advanceTimersByTimeAsync(250);
    expect(saves()).toEqual([['spertcfd_projects/p1', 'Edited']]);
  });

  it('refused, with a newer edit given meanwhile: the newer value is sent, once, and both settle', async () => {
    commit = denied;
    const driver = createFirestoreDriver(UID, DB);
    const first = rename(driver, 'First');
    let second: Promise<void> | undefined;
    duringTx = () => { second = rename(driver, 'Newer'); };
    await expect(driver.leaveProject('p1')).rejects.toBeTruthy();
    await vi.advanceTimersByTimeAsync(250);
    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined]);
    expect(saves()).toEqual([['spertcfd_projects/p1', 'Newer']]);
  });

  it("another project's waiting edit is sent either way", async () => {
    const driver = createFirestoreDriver(UID, DB);
    void rename(driver, 'Other', 'p2');
    await driver.leaveProject('p1');
    await vi.advanceTimersByTimeAsync(250);
    expect(saves()).toEqual([['spertcfd_projects/p2', 'Other']]);
  });
});
