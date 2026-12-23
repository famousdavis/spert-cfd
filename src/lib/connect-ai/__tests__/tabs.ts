// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Tabs of one browser, for the tests (v0.28.0): each a load of the real account session and the real Connect AI, with
 * a page that does what the contexts do. See `relay.ts` for the mocks a test file needs.
 */
import { vi } from 'vitest';
import type { Project } from '@/types';
import { settle, world } from '@/lib/account/__tests__/fake-suite';
import type { PageFacts } from '../paired-project';

const tabs: Array<{ close(): void }> = [];

/** Every tab goes, as after a test. */
export function closeTabs(): void {
  for (const tab of [...tabs]) tab.close();
  world().closePage();
}

export async function openTab({ beside = tabs.length > 0 } = {}) {
  if (beside) world().newTab();
  vi.resetModules();
  const account = await import('@/lib/account/session');
  const { getSession, patchSession, subscribeSession } = await import('@/lib/account/store');
  const ai = await import('../session');
  const { getAi } = await import('../store');

  const page = { list: [] as PageFacts['projects'], read: false, activeId: null as string | null, project: null as Project | null };
  let shown: PageFacts['driver'] | null = null;
  let unlisten: Array<() => void> = [];
  const feed = () => {
    if (shown && shown === getSession().driver) {
      ai.feedAi({ driver: shown, listRead: page.read, projects: page.list, prefs: shown.getProjectPrefs(), activeId: page.activeId, project: page.project });
    }
  };
  async function load(id: string | null): Promise<void> {
    const driver = getSession().driver;
    page.activeId = id;
    feed();
    page.project = id ? await driver.loadProject(id).catch(() => null) : null;
    if (id && driver.mode === 'cloud') {
      unlisten.push(driver.onProjectChange(id, (p) => { if (p && page.activeId === id) { page.project = p; feed(); } }));
    }
    feed();
  }
  /** The list has its first answer: the page opens the project that was open. */
  function took(list: PageFacts['projects']): void {
    const first = !page.read;
    Object.assign(page, { list, read: true });
    feed();
    if (first) void load(getSession().driver.getActiveProjectId());
  }
  function follow(): void {
    const { driver, status } = getSession();
    if (driver === shown || status === 'restoring') return;
    for (const stop of unlisten) stop();
    unlisten = [];
    shown = driver;
    Object.assign(page, { list: [], read: false, activeId: null, project: null });
    if (driver.mode === 'cloud') unlisten.push(driver.onProjectListChange((list) => { if (shown === driver) took(list); }));
    unlisten.push(driver.onProjectPrefsChange(feed));
    driver.loadProjectList().then((list) => {
      if (shown !== driver) return;
      took(list);
      account.accountListSettled(driver, true);
    }, () => account.accountListSettled(driver, false));
  }
  const stops = [subscribeSession(follow), account.startSession(), ai.startConnectAi()];
  follow();
  await settle();

  const tab = {
    ...account, ...ai, getSession, patchSession, getAi, page,
    /** The person opens another project, or none. Without `wait`, its data may still be on the way. */
    async open(id: string | null, { wait = true } = {}) {
      getSession().driver.setActiveProjectId(id);
      const loaded = load(id);
      if (wait) await loaded;
      await settle();
    },
    /** The person edits the open project. */
    async edit(patch: Partial<Project>) {
      const from = page.project!;
      page.project = { ...from, ...patch };
      void getSession().driver.saveProject(page.project, from);
      feed();
      await settle();
    },
    /** The person's list changes here: a delete, a rename. */
    async relist(change: () => unknown) {
      await change();
      page.list = await getSession().driver.loadProjectList();
      feed();
      await settle();
    },
    async connect(id = page.activeId!) {
      const outcome = ai.startAi({ id, name: page.list.find((p) => p.id === id)!.name });
      await settle();
      return outcome;
    },
    /** The tab closes, or crashes: its lock goes with it. */
    close() {
      for (const stop of [...stops, ...unlisten]) stop();
      const at = tabs.indexOf(tab);
      if (at >= 0) tabs.splice(at, 1);
    },
  };
  tabs.push(tab);
  return tab;
}
export type Tab = Awaited<ReturnType<typeof openTab>>;

/** Time goes by. */
export async function pass(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}
