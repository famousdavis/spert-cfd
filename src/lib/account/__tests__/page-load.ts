// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * One load of the page over `fake-suite`: the real session, with a page that
 * does what the contexts do. A test calls the three mocks itself (they are hoisted):
 *
 *   vi.mock('firebase/firestore', async () => (await import('./fake-suite')).firestore)
 *   vi.mock('firebase/auth', async () => (await import('./fake-suite')).authModule)
 *   vi.mock('@/lib/firebase', async () => (await import('./fake-suite')).firebaseLib())
 */
import { vi } from 'vitest';
import type { Project } from '@/types';
import { APP_VERSION } from '@/lib/constants';
import type { ProjectListItem } from '@/lib/storage-driver';
import { settle, world } from './fake-suite';

/** `beside`: a second tab, the first one still open. */
export async function loadPage({ beside = false } = {}) {
  if (beside) world().newTab();
  else world().closePage();
  vi.resetModules();
  const session = await import('../session');
  const { getSession, subscribeSession, patchSession } = await import('../store');
  const offer = await import('../offer');
  const { registerPage } = await import('../page');

  const seen = { list: [] as ProjectListItem[], resets: 0, statuses: [] as string[], everShown: new Set<string>() };
  let shownDriver: unknown;
  let importing: Promise<void> = Promise.resolve();
  async function read(): Promise<void> {
    const { driver, status } = getSession();
    if (status === 'restoring') return;
    try {
      const list = await driver.loadProjectList();
      if (getSession().driver !== driver) return;
      seen.list = list;
      list.forEach((p) => seen.everShown.add(p.name));
      session.accountListSettled(driver, true);
    } catch {
      session.accountListSettled(driver, false);
    }
  }
  const follow = () => {
    const { driver, status } = getSession();
    if (seen.statuses.at(-1) !== status) seen.statuses.push(status);
    if (driver === shownDriver) return;
    shownDriver = driver;
    void read();
  };
  subscribeSession(follow);
  registerPage({
    reset: () => { seen.list = []; seen.resets++; },
    reloadList: read,
    whenNotImporting: () => importing,
  });
  follow();
  const stop = session.startSession();
  await settle();
  return {
    ...session, ...offer, getSession, patchSession, writeTarget: () => getSession().driver, seen, stop, read,
    names: () => seen.list.map((p) => p.name),
    importUntil: (done: Promise<void>) => { importing = done; },
  };
}
export type PageLoad = Awaited<ReturnType<typeof loadPage>>;

// ── What a browser holds ───────────────────────────────

/** Stamped by this release: the app stamps an older one at its first read, signed in or not (`migrations.ts`). */
export const aProject = (id: string, name = id, more: Partial<Project> = {}): Project => ({
  id, name, createdAt: new Date(Date.UTC(2026, 0, 1) + [...id].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) % 1e9).toISOString(), updatedAt: '2026-01-02T00:00:00.000Z',
  workflow: [
    { id: 's1', name: 'To do', category: 'backlog', color: '#111111', order: 0 },
    { id: 's2', name: 'Done', category: 'done', color: '#222222', order: 1 },
  ],
  snapshots: [{ date: '2026-01-05', counts: { s1: 3, s2: 1 } }],
  settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  _version: APP_VERSION,
  ...more,
}) as Project;

/** This browser's own projects, stored as the app stores them. */
export function putInBrowser(...projects: Project[]): void {
  const index = JSON.parse(localStorage.getItem('cfd-lab') ?? JSON.stringify({ version: APP_VERSION, activeProjectId: null, projectIds: [] }));
  for (const p of projects) {
    localStorage.setItem(`cfd-lab-project-${p.id}`, JSON.stringify(p));
    if (!index.projectIds.includes(p.id)) index.projectIds.push(p.id);
  }
  localStorage.setItem('cfd-lab', JSON.stringify(index));
}

/** A project of this person, in the account. */
export function putInAccount(uid: string, { id, ...data }: Project, more: Record<string, unknown> = {}): void {
  world().docs.set(`spertcfd_projects/${id}`, { ...data, owner: uid, members: { [uid]: 'owner' }, _changeLog: [], ...more });
}

export const everything = (): Record<string, string> =>
  Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).sort().map((k) => [k, localStorage.getItem(k)!]));

export const accept = (): void => localStorage.setItem('spert_tos_accepted_version', '10-26-2026');
