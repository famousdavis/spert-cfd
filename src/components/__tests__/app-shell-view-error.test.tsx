// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.16.4: an error while rendering a tab is caught around the tab, so the
// header stays up and with it the account chip. Before v0.16.4 the only boundary wrapped the whole app, and a
// project the Projects tab could not render replaced everything, header
// included, on every load.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ReactNode } from 'react';

const h = vi.hoisted(() => ({
  throwInTab: true,
}));
const { passThrough } = vi.hoisted(() => ({
  passThrough: ({ children }: { children: ReactNode }) => children,
}));

// v0.22.0 (FRAME26): AppShell routes back to "/" from another route (the frame is held by the layout), and Next's
// useRouter throws outside the App Router. On "/" it never routes.
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/contexts/auth-context', async (real) => ({
  ...(await real<typeof import('@/contexts/auth-context')>()),
  AuthProvider: passThrough,
  useAuth: () => ({
    user: { uid: 'u1', displayName: 'Test User', email: 'test@example.com' },
    status: 'signedIn',
    firebaseAvailable: true,
  }),
}));
vi.mock('@/contexts/storage-context', () => ({
  useStorage: () => ({
    driver: { mode: 'cloud', loadProject: async () => null },
  }),
}));
vi.mock('@/contexts/project-list-context', () => ({
  ProjectListProvider: passThrough,
  useProjectList: () => ({ isLoaded: true, projects: [], activeProjectId: 'p1', switchProject: vi.fn() }),
}));
// v0.22.0 (FRAME26): AppShell's CFD heading row reads the loaded project (none here: "CFD").
vi.mock('@/contexts/active-project-context', () => ({ ActiveProjectProvider: passThrough, useActiveProject: () => ({ project: null }) }));
vi.mock('../invitation-banner', () => ({ InvitationBanner: () => null }));
vi.mock('../projects-tab', () => ({
  ProjectsTab: () => {
    if (h.throwInTab) throw new Error('a value the tab cannot render');
    return <p>Projects</p>;
  },
}));

import { AppShell } from '../app-shell';

describe('AppShell: an error in a tab', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    h.throwInTab = true;
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('is shown in place of the tab, not in place of the app', () => {
    render(<AppShell />);
    expect(screen.getByRole('alert').textContent).toContain('This view could not be displayed.');
    expect(screen.queryByText('Something went wrong')).toBeNull();
    expect(screen.getByRole('button', { name: 'Projects' })).toBeTruthy();
  });

  it('leaves the account chip', () => {
    render(<AppShell />);
    expect(screen.getByRole('button', { name: 'Signed in as Test. Open account.' })).toBeTruthy();
  });

  it('lets the user move to another tab', () => {
    render(<AppShell />);
    fireEvent.click(screen.getByRole('button', { name: 'About' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
