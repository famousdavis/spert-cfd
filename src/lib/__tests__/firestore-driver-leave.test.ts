// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// v0.25.7 (A-01): FirestoreDriver.leaveProject.
// - The write: a transaction that reads the project fresh, then exactly
//   `members.<uid>: deleteField()` and nothing else (the Leave rule refuses
//   any other affected key; no updatedAt).
// - Its own refusals: the owner FIELD (not the role), and a uid that is not
//   a key of `members`. Neither writes.
// - Hold-and-release of a save still in its 200 ms timer: dropped when the
//   Leave is made (and a save queued meanwhile too), put back unchanged when
//   it is refused (unless a newer save supersedes it).
// The rules' side is on the emulator (emulator-tests/leave-project.test.ts).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Project } from '@/types';

const DELETE = { _deleteField: true };
const mockSetDoc = vi.fn().mockResolvedValue(undefined);
const mockDoc = vi.fn((_db: unknown, col: string, id: string) => ({ id, path: `${col}/${id}` }));
const tx = { get: vi.fn(), update: vi.fn() };
// What the transaction's read sees, and how its commit ends.
let stored: { exists: boolean; data?: Record<string, unknown> } = { exists: true, data: {} };
let commit: () => Promise<void> = () => Promise.resolve();
// Lets a test act while the transaction is in flight.
let duringTx: () => void = () => {};
const mockRunTransaction = vi.fn(async (_db: unknown, fn: (t: typeof tx) => Promise<void>) => {
  await fn(tx);
  duringTx();
  await commit();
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

describe('a save still waiting: hold and release', () => {
  it('made: the waiting save is dropped (resolved, never written)', async () => {
    vi.useFakeTimers();
    const driver = createFirestoreDriver(UID, DB);
    const saved = driver.saveProject(project());
    await driver.leaveProject('p1');
    await expect(saved).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000);
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('made: the save is out of its timer BEFORE the transaction runs', async () => {
    vi.useFakeTimers();
    const driver = createFirestoreDriver(UID, DB);
    void driver.saveProject(project());
    let held = true;
    duringTx = () => {
      // Even with the debounce long past while the Leave is out, nothing fires.
      vi.advanceTimersByTime(1000);
      held = mockSetDoc.mock.calls.length === 0;
    };
    await driver.leaveProject('p1');
    expect(held).toBe(true);
  });

  it('made: a save queued while the Leave was out is dropped too', async () => {
    vi.useFakeTimers();
    const driver = createFirestoreDriver(UID, DB);
    let later: Promise<void> | undefined;
    duringTx = () => { later = driver.saveProject(project('Renamed meanwhile')); };
    await driver.leaveProject('p1');
    await expect(later).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(1000);
    expect(mockSetDoc).not.toHaveBeenCalled();
  });

  it('refused: the waiting save goes back in its timer unchanged and is written once', async () => {
    vi.useFakeTimers();
    commit = () => Promise.reject(Object.assign(new Error('x'), { code: 'permission-denied' }));
    const driver = createFirestoreDriver(UID, DB);
    const saved = driver.saveProject(project('Edited'));
    await expect(driver.leaveProject('p1')).rejects.toBeTruthy();
    expect(mockSetDoc).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(250);
    await expect(saved).resolves.toBeUndefined();
    expect(mockSetDoc).toHaveBeenCalledTimes(1);
    expect(mockSetDoc.mock.calls[0][1]).toMatchObject({ name: 'Edited' });
  });

  it('refused by its own check: the same', async () => {
    vi.useFakeTimers();
    stored.data = { owner: UID, members: { [UID]: 'owner' } };
    const driver = createFirestoreDriver(UID, DB);
    void driver.saveProject(project('Edited'));
    await expect(driver.leaveProject('p1')).rejects.toBeInstanceOf(LeaveRefusedError);
    await vi.advanceTimersByTimeAsync(250);
    expect(mockSetDoc).toHaveBeenCalledTimes(1);
  });

  it('refused, with a newer save queued meanwhile: the newer one is written, once, and the held one settles', async () => {
    vi.useFakeTimers();
    commit = () => Promise.reject(Object.assign(new Error('x'), { code: 'unavailable' }));
    const driver = createFirestoreDriver(UID, DB);
    const first = driver.saveProject(project('First'));
    duringTx = () => { void driver.saveProject(project('Newer')); };
    await expect(driver.leaveProject('p1')).rejects.toBeTruthy();
    await expect(first).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(250);
    expect(mockSetDoc).toHaveBeenCalledTimes(1);
    expect(mockSetDoc.mock.calls[0][1]).toMatchObject({ name: 'Newer' });
  });

  it("another project's waiting save is untouched either way", async () => {
    vi.useFakeTimers();
    const driver = createFirestoreDriver(UID, DB);
    void driver.saveProject({ ...project('Other'), id: 'p2' });
    await driver.leaveProject('p1');
    await vi.advanceTimersByTimeAsync(250);
    expect(mockSetDoc).toHaveBeenCalledTimes(1);
    expect(mockSetDoc.mock.calls[0][0]).toEqual({ id: 'p2', path: 'spertcfd_projects/p2' });
  });
});
