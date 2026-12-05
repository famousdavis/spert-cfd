// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.25.7 (A-01): Leave project on the Projects tab.
// - Offered on the tile of an editor and a viewer, and of someone given the
//   role 'owner' without being the owner field; never to the owner field, and
//   never in local mode.
// - The confirmation's words; Cancel leaves nothing.
// - Made: "You left “X”." Refused: the refusal's words, always shown, and the
//   context is asked for nothing else (no delete).
// - "Leaving…" while a Leave is out.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import type { ProjectListItem } from '@/lib/storage-driver';

type Item = ProjectListItem;
const h = vi.hoisted(() => ({
  prefsReady: { status: 'ready' as const, prefs: {} },
  list: {
    projects: [] as Item[],
    activeProjectId: null as string | null,
    driverLoading: false,
    createProject: vi.fn(),
    loadSampleProject: vi.fn(),
    cloneProject: vi.fn(),
    deleteProject: vi.fn(),
    leaveProject: vi.fn(),
    isLeaving: () => false,
    leavingIds: new Set<string>() as ReadonlySet<string>,
    renameProject: vi.fn(),
    moveProject: vi.fn(),
  },
  storage: {
    driver: {
      mode: 'cloud' as 'local' | 'cloud',
      workspaceId: 'me',
      loadProject: vi.fn(),
      exportProject: vi.fn(),
      getProjectPrefs: () => h.prefsReady,
      onProjectPrefsChange: () => () => {},
      setProjectPref: () => null,
      onProjectPrefsRefused: () => () => {},
      retryProjectPrefs: () => {},
    },
  },
}));

vi.mock('@/contexts/project-list-context', () => ({ useProjectList: () => h.list }));
vi.mock('@/contexts/storage-context', () => ({ useStorage: () => h.storage }));
vi.mock('@/contexts/active-project-context', () => ({ useActiveProject: () => ({ project: null }) }));
vi.mock('@/hooks/use-import-state', () => ({
  useImportState: () => ({
    flowPhase: { phase: 'idle' },
    applying: false,
    inputRef: { current: null },
    setDecision: vi.fn(),
    handleImportClick: vi.fn(),
    handleFileChange: vi.fn(),
    handleConfirmImport: vi.fn(),
    handleCancel: vi.fn(),
    handleReplaceConfirmed: vi.fn(),
    dismissReplaceConfirm: vi.fn(),
    handleDismissBanner: vi.fn(),
  }),
}));
vi.mock('../sharing-modal', () => ({ SharingModal: () => null }));

import { ProjectsTab } from '../projects-tab';

const ITEMS: Item[] = [
  { id: 'o', name: 'Own', role: 'owner', owner: 'me', memberCount: 2 },
  { id: 'e', name: 'Ed', role: 'editor', owner: 'them', memberCount: 2 },
  { id: 'v', name: 'View', role: 'viewer', owner: 'them', memberCount: 3 },
];

const leaveButton = (name: string) => screen.queryByRole('button', { name: `Leave “${name}”` }) as HTMLButtonElement | null;
const renderTab = () => render(<ProjectsTab onOpenInCfd={vi.fn()} onOpenSample={vi.fn()} />);

beforeEach(() => {
  h.list.projects = ITEMS;
  h.list.leavingIds = new Set();
  h.storage.driver.mode = 'cloud';
  h.storage.driver.loadProject.mockReset().mockResolvedValue(null);
  h.list.leaveProject.mockReset().mockResolvedValue(undefined);
  h.list.deleteProject.mockReset();
});

describe('the gate', () => {
  it('offered to an editor and a viewer, not to the owner field', () => {
    renderTab();
    expect(leaveButton('Ed')).not.toBeNull();
    expect(leaveButton('View')).not.toBeNull();
    expect(leaveButton('Own')).toBeNull();
    expect(leaveButton('Ed')!.title).toBe('Leave project');
  });

  it('offered to the role owner without the owner field; not to the owner field holding another role', () => {
    h.list.projects = [
      { id: 'r', name: 'RoleOwner', role: 'owner', owner: 'them', memberCount: 2 },
      { id: 'f', name: 'FieldOwner', role: 'editor', owner: 'me', memberCount: 2 },
    ];
    renderTab();
    expect(leaveButton('RoleOwner')).not.toBeNull();
    expect(leaveButton('FieldOwner')).toBeNull();
  });

  it('never in local mode, even on items that carry a role and an owner', () => {
    h.storage.driver.mode = 'local';
    renderTab();
    expect(screen.queryAllByRole('button', { name: /^Leave / })).toHaveLength(0);
  });
});

describe('the confirmation', () => {
  it('names the project in the ruled words; Cancel leaves nothing', () => {
    renderTab();
    fireEvent.click(leaveButton('Ed')!);
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Leave this project?')).toBeTruthy();
    expect(within(dialog).getByText(
      'You will no longer see “Ed” or be able to open it. Its owner can add you back at any time, without asking you.',
    )).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Leave project' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(h.list.leaveProject).not.toHaveBeenCalled();
  });
});

describe('the outcome', () => {
  it('made: leaves through the context, then "You left “Ed”."; no delete', async () => {
    renderTab();
    fireEvent.click(leaveButton('Ed')!);
    await act(async () => {
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave project' }));
    });
    expect(h.list.leaveProject).toHaveBeenCalledTimes(1);
    expect(h.list.leaveProject).toHaveBeenCalledWith('e');
    expect(h.list.deleteProject).not.toHaveBeenCalled();
    expect(document.querySelector('[data-leave-status]')?.textContent).toBe('You left “Ed”.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('refused: the refusal is shown in the ruled words, and nothing else is asked for', async () => {
    h.list.leaveProject.mockRejectedValue(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
    renderTab();
    fireEvent.click(leaveButton('View')!);
    await act(async () => {
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave project' }));
    });
    expect(screen.getByRole('alert').textContent).toContain(
      'You couldn’t leave “View”: the server refused it. Nothing was changed.',
    );
    expect(h.list.deleteProject).not.toHaveBeenCalled();
    expect(document.querySelector('[data-leave-status]')?.textContent).toBe('');
    // The tile is still there: the list is the context's, and it changed nothing.
    expect(leaveButton('View')).not.toBeNull();
  });

  it('"Leaving…" while a Leave is out, and Leave disabled', () => {
    h.list.leavingIds = new Set(['e']);
    renderTab();
    expect(screen.getByText('Leaving…')).toBeTruthy();
    expect(leaveButton('Ed')!.disabled).toBe(true);
    expect(leaveButton('Ed')!.title).toBe('Leaving…');
    expect(leaveButton('View')!.disabled).toBe(false);
  });
});
