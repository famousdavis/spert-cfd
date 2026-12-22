// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom
/**
 * v0.27.0: a transaction started at a close does not arrive, so at `pagehide`
 * the field in focus gives what was typed, and then what the account does not
 * have is kept in this browser. In cloud mode an edit goes to the driver with
 * the copy it was made on, and the page shows what the driver gives back.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { Project } from '@/types';

const project = {
  id: 'p',
  name: 'A',
  workflow: [],
  snapshots: [{ date: '2026-12-01', counts: { s1: 1 } }],
  settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
} as unknown as Project;

const calls: string[] = [];
let deliver: (p: Project) => void;
const driver = {
  mode: 'cloud' as const,
  workspaceId: 'u',
  loadProject: vi.fn(async () => project),
  saveProject: vi.fn(async (_project: Project, _from: Project, _how?: unknown) => { calls.push('save'); }),
  closeHold: vi.fn(() => { calls.push('hold'); return 1; }),
  flush: vi.fn(async () => { calls.push('flush'); }),
  onProjectChange: vi.fn((_id: string, callback: (p: Project) => void) => { deliver = callback; return () => {}; }),
};
vi.mock('@/contexts/storage-context', () => ({ useStorage: () => ({ driver }) }));
vi.mock('@/contexts/project-list-context', () => ({
  useProjectList: () => ({ activeProjectId: 'p', projectUpdateKey: 0, projects: [], importedActiveProject: null, isLeaving: () => false }),
}));
import { ActiveProjectProvider, useActiveProject } from '../active-project-context';
import { GridCell } from '@/components/grid/grid-cell';

const wrapper = ({ children }: { children: ReactNode }) => <ActiveProjectProvider>{children}</ActiveProjectProvider>;
const day = (count: number) => [{ date: '2026-12-01', counts: { s1: count } }];

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
});
afterEach(() => vi.restoreAllMocks());

function Count() {
  const { snapshots, updateSnapshots } = useActiveProject();
  if (!snapshots.length) return null;
  return (
    <table><tbody><tr>
      <GridCell fieldId="c" value={snapshots[0].counts.s1} onChange={(n) => updateSnapshots(day(n))} onKeyDown={() => {}} inputRef={() => {}} isWipViolation={false} ariaLabel="cell" />
    </tr></tbody></table>
  );
}

describe('a page that is closed', () => {
  it('takes what is typed in the field in focus, then holds what is unsent, then flushes', async () => {
    await act(async () => { render(<Count />, { wrapper }); });
    const cell = screen.getByLabelText<HTMLInputElement>('cell');
    act(() => cell.focus());
    fireEvent.change(cell, { target: { value: '7' } });
    expect(calls).toEqual([]);
    window.dispatchEvent(new Event('pagehide'));
    expect(calls).toEqual(['save', 'hold', 'flush']);
    expect(driver.saveProject.mock.calls[0][0].snapshots).toEqual(day(7));
  });
});

describe('an edit in cloud mode', () => {
  it('goes to the driver with the copy it was made on, and changes nothing on the page until the driver gives it back', async () => {
    const { result } = renderHook(() => useActiveProject(), { wrapper });
    await act(async () => {});
    act(() => result.current.updateSnapshots(day(5), { filled: true }));
    expect(driver.saveProject).toHaveBeenCalledExactlyOnceWith({ ...project, snapshots: day(5) }, project, { filled: true });
    expect(result.current.snapshots).toEqual(day(1));
    act(() => deliver({ ...project, snapshots: day(5) }));
    expect(result.current.snapshots).toEqual(day(5));
  });

  it("carries the render's copy, though a delivery came after that render", async () => {
    const { result } = renderHook(() => useActiveProject(), { wrapper });
    await act(async () => {});
    const { updateSettings } = result.current;
    act(() => deliver({ ...project, snapshots: day(9) }));
    act(() => updateSettings({ showWipWarnings: false }));
    const [given, from] = driver.saveProject.mock.calls[0];
    expect(from).toBe(project);
    expect(given.snapshots).toEqual(day(1));
  });
});
