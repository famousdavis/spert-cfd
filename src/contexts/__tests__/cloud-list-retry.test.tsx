// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom
/**
 * v0.27.0: a cloud list that cannot be read is read again, every 15 s and when
 * the browser comes back online, with no click. Until one read answers, nothing
 * stands for the account's list.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';

const driver = {
  mode: 'cloud' as const,
  workspaceId: 'u',
  loadProjectList: vi.fn(),
  getActiveProjectId: vi.fn(() => 'a'),
  setActiveProjectId: vi.fn(),
  onProjectListChange: vi.fn(() => () => {}),
  retryProjectPrefs: vi.fn(),
};
vi.mock('@/contexts/storage-context', () => ({ useStorage: () => ({ driver }) }));
import { ProjectListProvider, useProjectList } from '../project-list-context';

const wrapper = ({ children }: { children: ReactNode }) => <ProjectListProvider>{children}</ProjectListProvider>;
const unreached = () => Promise.reject(Object.assign(new Error('unavailable'), { code: 'unavailable' }));
const LIST = [{ id: 'a', name: 'A' }];
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const online = () => act(async () => { window.dispatchEvent(new Event('online')); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  driver.loadProjectList.mockReset().mockImplementation(unreached);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function opened() {
  const page = renderHook(() => useProjectList(), { wrapper });
  await wait(0);
  return page;
}
const reads = () => driver.loadProjectList.mock.calls.length;

describe('the cloud project list', () => {
  it('is read again after 15 s, and until it is there the page is still loading', async () => {
    const { result } = await opened();
    expect([reads(), result.current.driverLoading, result.current.projects]).toEqual([1, true, []]);
    await wait(14_999);
    expect(reads()).toBe(1);
    driver.loadProjectList.mockResolvedValue(LIST);
    await wait(1);
    expect(reads()).toBe(2);
    expect([result.current.driverLoading, result.current.projects, result.current.activeProjectId]).toEqual([false, LIST, 'a']);
    await wait(60_000);
    await online();
    expect(reads()).toBe(2);
  });

  it('is read at once when the browser comes back online; that read is the next one, not one more', async () => {
    await opened();
    await wait(5000);
    await online();
    expect(reads()).toBe(2);
    await wait(14_999);
    expect(reads()).toBe(2);
    await wait(1);
    expect(reads()).toBe(3);
  });

  it('is not read twice at a time', async () => {
    let answer!: (list: typeof LIST) => void;
    driver.loadProjectList.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    const { result } = await opened();
    await online();
    expect(reads()).toBe(1);
    await act(async () => answer(LIST));
    expect(result.current.projects).toEqual(LIST);
  });

  it('is not read once the page is gone', async () => {
    const { unmount } = await opened();
    unmount();
    await wait(60_000);
    window.dispatchEvent(new Event('online'));
    expect(reads()).toBe(1);
  });
});
