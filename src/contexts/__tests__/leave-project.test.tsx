// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom
//
// v0.25.7 (A-01): ProjectListContext.leaveProject over a cloud-mode driver
// double (the real driver's write is in firestore-driver-leave.test.ts, and on
// the emulator in emulator-tests/leave-project.test.ts).
// - Made: the project leaves the list at once; never the cloud delete; the
//   person's colour, archive and order are left alone; the open project moves
//   on, as after a delete (the first not archived).
// - Refused: nothing changes here, and the driver's error comes back.
// - The order (Orch-A01's ruling): the project's own listener is refused once
//   the Leave lands, and its revoked event can come before or after the
//   Leave's answer. Before: the open project is not emptied (the CFD tab is
//   never blank); after: the open project has already moved on, and stays.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import React from 'react';
import type { StorageDriver, ProjectListItem } from '@/lib/storage-driver';
import type { Project } from '@/types';
import type { PrefsRead } from '@/lib/project-prefs';

let driver: StorageDriver;
vi.mock('@/contexts/storage-context', () => ({
  useStorage: () => ({ driver }),
}));

import { ProjectListProvider, useProjectList } from '../project-list-context';
import { ActiveProjectProvider, useActiveProject } from '../active-project-context';

function project(id: string): Project {
  return {
    id,
    name: id.toUpperCase(),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    workflow: [
      { id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
      { id: 'done', name: 'Done', color: '#22c55e', category: 'done', order: 1 },
    ],
    snapshots: [],
    settings: { gridSortNewestFirst: false, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  };
}

const LIST: ProjectListItem[] = [
  { id: 's1', name: 'S1', owner: 'uid-other', role: 'editor', memberCount: 2 },
  { id: 's2', name: 'S2', owner: 'uid-other', role: 'viewer', memberCount: 2 },
  { id: 'o1', name: 'O1', owner: 'uid-me', role: 'owner', memberCount: 1 },
];

let activeId: string | null;
let prefs: PrefsRead;
let answer: { resolve: () => void; reject: (err: unknown) => void };

function cloudDouble(): StorageDriver {
  return {
    mode: 'cloud',
    workspaceId: 'uid-me',
    loadProjectList: vi.fn(async () => LIST),
    loadProject: vi.fn(async (id: string) => project(id)),
    createProject: vi.fn(async () => {}),
    saveProject: vi.fn(async () => {}),
    deleteProject: vi.fn(async () => {}),
    getActiveProjectId: vi.fn(() => activeId),
    setActiveProjectId: vi.fn((id: string | null) => { activeId = id; }),
    moveProject: vi.fn(async () => ({ kind: 'unchanged' as const })),
    getProjectPrefs: () => prefs,
    onProjectPrefsChange: () => () => {},
    setProjectPref: vi.fn(() => null),
    onProjectPrefsRefused: () => () => {},
    retryProjectPrefs: vi.fn(),
    onProjectChange: vi.fn(() => () => {}),
    onProjectListChange: vi.fn(() => () => {}),
    exportProject: vi.fn(() => '{}'),
    importProject: vi.fn(() => null),
    flush: vi.fn(),
    cancelPendingSaves: vi.fn(),
    removeCollaborator: vi.fn(async () => {}),
    changeMemberRole: vi.fn(async () => {}),
    leaveProject: vi.fn(() => new Promise<void>((resolve, reject) => { answer = { resolve, reject }; })),
    listPendingInvites: vi.fn(async () => []),
    revokeInvite: vi.fn(async () => {}),
    resendInvite: vi.fn(async () => {}),
  };
}

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <ProjectListProvider>
    <ActiveProjectProvider>{children}</ActiveProjectProvider>
  </ProjectListProvider>
);

async function settle(fn: () => unknown = () => {}) {
  await act(async () => {
    fn();
    await new Promise((res) => setTimeout(res, 20));
  });
}

async function mount() {
  const r = renderHook(() => ({ list: useProjectList(), active: useActiveProject() }), { wrapper });
  await settle();
  return r;
}

function revoke(id: string) {
  window.dispatchEvent(new CustomEvent('spert:project-access-revoked', { detail: { id } }));
}

const ids = (list: ProjectListItem[]) => list.map((p) => p.id);

beforeEach(() => {
  localStorage.clear();
  activeId = 's1';
  prefs = { status: 'ready', prefs: {} };
  driver = cloudDouble();
});

describe('a Leave made', () => {
  it('drops the project from the list at once, never by the cloud delete, and leaves prefs and order alone', async () => {
    const { result } = await mount();
    let outcome = '';
    await settle(() => { void result.current.list.leaveProject('s2').then(() => { outcome = 'made'; }); });
    expect(result.current.list.leavingIds.has('s2')).toBe(true);
    expect(ids(result.current.list.projects)).toEqual(['s1', 's2', 'o1']);
    await settle(() => answer.resolve());
    expect(outcome).toBe('made');
    expect(ids(result.current.list.projects)).toEqual(['s1', 'o1']);
    expect(result.current.list.leavingIds.size).toBe(0);
    expect(driver.leaveProject).toHaveBeenCalledWith('s2');
    expect(driver.deleteProject).not.toHaveBeenCalled();
    expect(driver.setProjectPref).not.toHaveBeenCalled();
    expect(driver.moveProject).not.toHaveBeenCalled();
    // Not the open project: the open one stays.
    expect(result.current.list.activeProjectId).toBe('s1');
    expect(result.current.active.project?.id).toBe('s1');
  });

  it('the open project moves on to the first not archived, and is loaded', async () => {
    prefs = { status: 'ready', prefs: { s2: { archived: true } } };
    const { result } = await mount();
    expect(result.current.active.project?.id).toBe('s1');
    await settle(() => { void result.current.list.leaveProject('s1'); });
    await settle(() => answer.resolve());
    expect(ids(result.current.list.projects)).toEqual(['s2', 'o1']);
    expect(result.current.list.activeProjectId).toBe('o1');
    expect(activeId).toBe('o1');
    expect(result.current.active.project?.id).toBe('o1');
  });
});

describe('a Leave refused', () => {
  it('changes nothing here and passes the error on', async () => {
    const { result } = await mount();
    const denied = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    let caught: unknown;
    await settle(() => { void result.current.list.leaveProject('s1').catch((e: unknown) => { caught = e; }); });
    await settle(() => answer.reject(denied));
    expect(caught).toBe(denied);
    expect(ids(result.current.list.projects)).toEqual(['s1', 's2', 'o1']);
    expect(result.current.list.activeProjectId).toBe('s1');
    expect(activeId).toBe('s1');
    expect(result.current.active.project?.id).toBe('s1');
    expect(result.current.list.leavingIds.size).toBe(0);
    expect(driver.deleteProject).not.toHaveBeenCalled();
    expect(driver.setActiveProjectId).not.toHaveBeenCalled();
  });
});

describe('the revoked event and the Leave, in either order', () => {
  it('revoked BEFORE the answer: the open project is not emptied; then it moves on', async () => {
    const { result } = await mount();
    await settle(() => { void result.current.list.leaveProject('s1'); });
    await settle(() => revoke('s1'));
    // Not blank in between: the copy stays until the context moves on.
    expect(result.current.active.project?.id).toBe('s1');
    await settle(() => answer.resolve());
    expect(result.current.list.activeProjectId).toBe('s2');
    expect(result.current.active.project?.id).toBe('s2');
    expect(ids(result.current.list.projects)).toEqual(['s2', 'o1']);
  });

  it('revoked AFTER the answer: the open project has moved on, and the event changes nothing', async () => {
    const { result } = await mount();
    await settle(() => { void result.current.list.leaveProject('s1'); });
    await settle(() => answer.resolve());
    expect(result.current.active.project?.id).toBe('s2');
    await settle(() => revoke('s1'));
    expect(result.current.list.activeProjectId).toBe('s2');
    expect(result.current.active.project?.id).toBe('s2');
  });

  it('control: a revocation of the open project that is NOT being left still empties it, as before', async () => {
    const { result } = await mount();
    await settle(() => revoke('s1'));
    expect(result.current.active.project).toBeNull();
  });
});

describe('a new session while a Leave is out (v0.27.0)', () => {
  const deny = Object.assign(new Error('late'), { code: 'aborted' });

  it('the Leave goes with its session; one of the same project begun in the next is not ended by its late answer', async () => {
    const { result, rerender } = await mount();
    await settle(() => { void result.current.list.leaveProject('s2').catch(() => {}); });
    const old = answer;
    expect(result.current.list.leavingIds.has('s2')).toBe(true);

    driver = cloudDouble();
    await settle(() => rerender());
    expect([result.current.list.leavingIds.size, result.current.list.isLeaving('s2')]).toEqual([0, false]);

    await settle(() => { void result.current.list.leaveProject('s2'); });
    await settle(() => old.reject(deny));
    expect([result.current.list.leavingIds.has('s2'), result.current.list.isLeaving('s2')]).toEqual([true, true]);
    await settle(() => answer.resolve());
    expect(ids(result.current.list.projects)).toEqual(['s1', 'o1']);
    expect([result.current.list.leavingIds.size, result.current.list.isLeaving('s2')]).toEqual([0, false]);
  });

  it('access lost to a project whose Leave was cut short empties it, as any other', async () => {
    const { result, rerender } = await mount();
    await settle(() => { void result.current.list.leaveProject('s1').catch(() => {}); });
    driver = cloudDouble();
    await settle(() => rerender());
    expect(result.current.active.project?.id).toBe('s1');
    await settle(() => revoke('s1'));
    expect(result.current.active.project).toBeNull();
  });
});
