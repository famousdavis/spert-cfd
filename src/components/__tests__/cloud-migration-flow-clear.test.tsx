// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.26.1 (ACCT26 CL-02, CL-04, CL-06, R1): "clear the local copies" after an
// upload removes only what that upload put in the account and nothing has
// changed since. Until v0.26.0 it removed every project this browser listed.
// Real: the flow, migrateLocalToCloud, the local driver, keepLocalCopy. Fake:
// the account (a map the fake cloud driver writes) and the contexts.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { createRef } from 'react';
import type { Project } from '@/types';
import type { ProjectListItem, StorageDriver } from '@/lib/storage-driver';

const ME = 'uid-me';
const h = vi.hoisted(() => ({
  projects: [] as { id: string; name: string }[],
  driver: null as unknown,
  switchMode: vi.fn(),
  account: new Map<string, { id: string; name: string; members?: Record<string, string> }>(),
  /** Runs while the create of this project is on its way to the account. */
  during: (_name: string): void => {},
}));
vi.mock('@/contexts/storage-context', () => ({ useStorage: () => ({ driver: h.driver, switchMode: h.switchMode }) }));
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: { uid: 'uid-me' } }) }));
vi.mock('@/contexts/project-list-context', () => ({ useProjectList: () => ({ projects: h.projects }) }));
vi.mock('@/lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, _col: string, id: string) => ({ id }),
  // As the deployed rules answer: a project that is absent, or not this person's, is refused.
  getDoc: async ({ id }: { id: string }) => {
    const found = h.account.get(id);
    if (!found?.members?.['uid-me']) throw Object.assign(new Error('denied'), { code: 'permission-denied' });
    return { exists: () => true, data: () => found };
  },
}));
vi.mock('@/lib/firestore-driver', () => ({
  createFirestoreDriver: () => ({
    createProject: async (p: Project) => {
      await Promise.resolve();
      h.during(p.name);
      h.account.set(p.id, structuredClone({ ...p, members: { 'uid-me': 'owner' } }));
    },
  }),
}));

import { CloudMigrationFlow, type CloudMigrationFlowHandle } from '../cloud-migration-flow';
import { createLocalStorageDriver } from '@/lib/local-storage-driver';
import { keepLocalCopy } from '@/lib/keep-local-copy';

const project = (id: string, name: string, days: number[]): Project => ({
  id,
  name,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  workflow: [{ id: 'bl', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 }],
  snapshots: days.map((d) => ({ date: `2026-12-${String(d).padStart(2, '0')}`, counts: { bl: d } })),
  settings: { gridSortNewestFirst: false, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
});
const KEY = 'cfd-lab-project-';
const daysOf = (p: Project) => p.snapshots.map((s) => Number(s.date.slice(8)));
/** Every project data key in this browser, listed or not: "name{days}". */
const browser = () =>
  Object.keys(localStorage).filter((k) => k.startsWith(KEY)).map((k) => JSON.parse(localStorage.getItem(k)!) as Project)
    .map((p) => `${p.name}{${daysOf(p)}}`).sort();
const account = () => [...h.account.values()].map((p) => `${p.name}{${daysOf(p as Project)}}`).sort();
const make = (p: Project) => void createLocalStorageDriver().createProject(p);
const record = (id: string, day: number) => {
  const p = JSON.parse(localStorage.getItem(KEY + id)!) as Project;
  void createLocalStorageDriver().saveProject({ ...p, snapshots: [...p.snapshots, ...project('x', 'x', [day]).snapshots] }, p);
};
/** The projects this tab lists now; a project another tab makes later is not among them. */
async function thisTabLists() {
  h.projects = (await createLocalStorageDriver().loadProjectList()) as ProjectListItem[];
}

const CLEAR = 'After the upload, clear the local copies of the projects that were uploaded';
async function upload({ clear, before = () => {} }: { clear: boolean; before?: () => void }) {
  const ref = createRef<CloudMigrationFlowHandle>();
  render(<CloudMigrationFlow ref={ref} />);
  act(() => ref.current!.requestCloudSwitch());
  if (clear) fireEvent.click(screen.getByRole('checkbox', { name: CLEAR }));
  before();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Upload' }));
    await new Promise((res) => setTimeout(res, 20));
  });
}

beforeEach(() => {
  localStorage.clear();
  h.account.clear();
  h.switchMode.mockReset();
  h.during = () => {};
  h.driver = createLocalStorageDriver();
});

describe('CL-02: a kept copy worked on here, then uploaded with the box ticked', () => {
  beforeEach(async () => {
    h.account.set('c1', { ...project('c1', 'Board', [1]), members: { [ME]: 'owner' } } as never);
    await keepLocalCopy([{ id: 'c1', name: 'Board' }], {
      loadProject: async () => project('c1', 'Board', [1]),
      getProjectPrefs: () => ({ status: 'ready', prefs: {} }),
    } as unknown as StorageDriver);
    record('c1', 2);
    make(project('made', 'Made here', [5]));
    await thisTabLists();
  });

  it('the skipped copy stays, with the work; the control, a project made here, is uploaded whole and cleared', async () => {
    await upload({ clear: true });
    expect(browser()).toEqual(['Board{1,2}']);
    expect(account()).toEqual(['Board{1}', 'Made here{5}']);
    expect(h.switchMode).toHaveBeenCalledWith('cloud');
  });

  it('says, after it, that the skipped copy and its changes are still only here', async () => {
    await upload({ clear: true });
    expect(screen.getByText(/^Migration complete/).textContent).toBe(
      "Migration complete: 1 uploaded, 1 skipped. Skipped projects were already in your account, so they weren't uploaded. Their copies in this browser are still here. Changes you made to them here aren't in your account.",
    );
  });

  it('not ticked: nothing is cleared', async () => {
    await upload({ clear: false });
    expect(browser()).toEqual(['Board{1,2}', 'Made here{5}']);
  });
});

describe('other projects the upload did not put in the account as they are now', () => {
  beforeEach(async () => {
    make(project('a', 'Alpha', [1]));
    make(project('b', 'Bravo', [1]));
    await thisTabLists();
  });

  it('control: every project landed and unchanged: all cleared, and no word about skipped ones', async () => {
    await upload({ clear: true });
    expect(browser()).toEqual([]);
    expect(JSON.parse(localStorage.getItem('cfd-lab')!).projectIds).toEqual([]);
    expect(account()).toEqual(['Alpha{1}', 'Bravo{1}']);
    expect(screen.getByText(/^Migration complete/).textContent).toBe('Migration complete: 2 uploaded, 0 skipped.');
  });

  it('CL-04: one another tab made after this tab read its list stays', async () => {
    await upload({ clear: true, before: () => make(project('t', 'Made in the other tab', [3])) });
    expect(browser()).toEqual(['Made in the other tab{3}']);
    expect(JSON.parse(localStorage.getItem('cfd-lab')!).projectIds).toEqual(['t']);
  });

  it('CL-06: one edited while the upload ran stays, with the edit; the other is cleared', async () => {
    h.during = (name) => { if (name === 'Bravo') record('a', 9); };
    await upload({ clear: true });
    expect(account()).toEqual(['Alpha{1}', 'Bravo{1}']);
    expect(browser()).toEqual(['Alpha{1,9}']);
  });

  it('one that cannot be read is not uploaded, and stays byte for byte', async () => {
    localStorage.setItem(`${KEY}a`, '{"id":"a"');
    await upload({ clear: true });
    expect(account()).toEqual(['Bravo{1}']);
    expect(Object.keys(localStorage).filter((k) => k.startsWith(KEY))).toEqual([`${KEY}a`]);
    expect(localStorage.getItem(`${KEY}a`)).toBe('{"id":"a"');
  });

  it('an upload that fails part-way clears nothing, the project that landed included', async () => {
    h.during = (name) => { if (name === 'Bravo') throw new Error('refused'); };
    await upload({ clear: true });
    expect(browser()).toEqual(['Alpha{1}', 'Bravo{1}']);
    expect(h.switchMode).not.toHaveBeenCalled();
    expect(screen.getByText(/Migration failed: refused/)).toBeTruthy();
  });

  it('one last saved by an older version, which reading it rewrites, is still cleared', async () => {
    const p = JSON.parse(localStorage.getItem(`${KEY}a`)!) as Project;
    localStorage.setItem(`${KEY}a`, JSON.stringify({ ...p, _version: '0.1.0' }));
    await upload({ clear: true });
    expect(browser()).toEqual([]);
  });
});

it('the question, before the upload, says which projects are not uploaded', async () => {
  make(project('a', 'Alpha', [1]));
  make(project('b', 'Bravo', [1]));
  await thisTabLists();
  const ref = createRef<CloudMigrationFlowHandle>();
  render(<CloudMigrationFlow ref={ref} />);
  act(() => ref.current!.requestCloudSwitch());
  expect(screen.getByText(/Upload to cloud\?/).textContent).toBe('You have 2 local projects. Upload to cloud?');
  expect(screen.getByText("Projects copied here from your account aren't uploaded if your account still has them. They stay in this browser.")).toBeTruthy();
  expect((screen.getByRole('checkbox', { name: CLEAR }) as HTMLInputElement).checked).toBe(false);
});
