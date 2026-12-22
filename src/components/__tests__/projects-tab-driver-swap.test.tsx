// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.19.0 (DASH26 O21, F6), on the whole page since v0.27.0: the Welcome panel stands for an empty list that was READ.
// - No frame of it across a sign-in from an empty browser: every render of the panel is recorded with whose turn it
//   was, because a check after act() cannot fail here (act() runs what hides a panel that showed for one frame).
// - An account whose list did not come is never shown as an empty one; an empty account shows the panel, and nothing
//   is written into it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, screen } from '@testing-library/react';

const h = vi.hoisted(() => ({ whose: (): string => '', panels: [] as string[] }));
vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib());
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock('../projects-empty-state', async (real) => {
  const { ProjectsEmptyState, ...rest } = await real<typeof import('../projects-empty-state')>();
  const Recorded = (props: Parameters<typeof ProjectsEmptyState>[0]) => {
    h.panels.push(h.whose());
    return <ProjectsEmptyState {...props} />;
  };
  return { ...rest, ProjectsEmptyState: Recorded };
});

import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { loadApp, pageSettles } from '@/lib/account/__tests__/load-app';
import { accept } from '@/lib/account/__tests__/page-load';

const panel = () => screen.queryByRole('region', { name: 'Welcome to SPERT® CFD' });

beforeEach(() => {
  newWorld();
  h.panels.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function fromAnEmptyBrowser() {
  const app = await loadApp();
  h.whose = () => app.getSession().status;
  expect(panel()).toBeTruthy(); // this browser: read, and empty
  h.panels.length = 0;
  accept();
  act(() => world().report(person('u1')));
  await pageSettles();
  expect(app.getSession().status).toBe('signedIn');
}

describe('the Welcome panel across a sign-in (F6)', () => {
  it('while the account\'s list is read: "Loading...", and no render of the panel; then, empty, the panel, and nothing written', async () => {
    world().holds = (what) => what === 'list';
    await fromAnEmptyBrowser();
    expect(h.panels).toEqual([]);
    expect(screen.getByText('Loading...')).toBeTruthy();
    await act(async () => { world().release(); });
    act(() => world().tell());
    await pageSettles();
    expect(panel()).toBeTruthy(); // control: the recorder sees it
    expect(h.panels.length).toBeGreaterThan(0);
    expect(world().projects()).toEqual([]);
  });

  it('the account\'s list cannot be read: never the panel', async () => {
    world().online = false;
    await fromAnEmptyBrowser();
    expect(h.panels).toEqual([]);
  });
});
