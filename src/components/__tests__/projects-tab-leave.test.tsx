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
// v0.25.8 (A-01 tile Leave, William 2026-12-05): Leave sits in Delete's slot,
// the end of the name row, always shown; a member's tile has no Delete; an
// owner's and every local tile keep Delete. Its name is Delete's pattern with
// Leave's verb ("Leave Ed"). Focus goes back to the tile's Leave on Cancel and
// on a refused Leave, as Delete's Cancel does (ruling A-2); a made Leave moves
// focus as a Delete does.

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

const leaveButton = (name: string) => screen.queryByRole('button', { name: `Leave ${name}` }) as HTMLButtonElement | null;
/** The control at the end of the tile's name row: Delete's slot. */
function slotButton(name: string): HTMLButtonElement {
  const nameRow = tileOf(name).firstElementChild as HTMLElement;
  const buttons = [...(nameRow.lastElementChild as HTMLElement).querySelectorAll('button')];
  expect(buttons).toHaveLength(1);
  return buttons[0] as HTMLButtonElement;
}
const tileOf = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^Open CFD for ${name}( \\(|$)`) }).closest('li[data-tile="true"]') as HTMLElement;
const tileButtonNames = (name: string) => [...tileOf(name).querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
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

describe('the slot (v0.25.8)', () => {
  it('a member\'s tile: Leave in Delete\'s slot, always shown, and no Delete anywhere on it', () => {
    renderTab();
    for (const name of ['Ed', 'View']) {
      const slot = slotButton(name);
      expect(slot.getAttribute('aria-label')).toBe(`Leave ${name}`);
      expect(slot.title).toBe('Leave project');
      expect(slot.disabled).toBe(false);
      // Not in the revealed row: nothing between it and the tile is hidden at rest.
      expect(slot.closest('.opacity-0')).toBeNull();
      const names = tileButtonNames(name);
      expect(names.filter((n) => n?.startsWith('Leave '))).toEqual([`Leave ${name}`]);
      expect(names.filter((n) => n?.startsWith('Delete '))).toEqual([]);
    }
  });

  it('the owner field\'s tile: Delete in the slot, enabled, and no Leave anywhere on it', () => {
    renderTab();
    const slot = slotButton('Own');
    expect(slot.getAttribute('aria-label')).toBe('Delete Own');
    expect(slot.disabled).toBe(false);
    expect(tileButtonNames('Own').filter((n) => n?.startsWith('Leave '))).toEqual([]);
  });

  it('local mode: every tile has Delete in the slot, enabled, and no Leave', () => {
    h.storage.driver.mode = 'local';
    renderTab();
    for (const name of ['Own', 'Ed', 'View']) {
      const slot = slotButton(name);
      expect(slot.getAttribute('aria-label')).toBe(`Delete ${name}`);
      expect(slot.disabled).toBe(false);
      expect(tileButtonNames(name).filter((n) => n?.startsWith('Leave '))).toEqual([]);
    }
  });

  it('the slot\'s Leave reaches the existing flow: the confirmation, then the write', async () => {
    renderTab();
    fireEvent.click(slotButton('Ed'));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Leave this project?')).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Leave project' }));
    });
    expect(h.list.leaveProject).toHaveBeenCalledWith('e');
    expect(h.list.deleteProject).not.toHaveBeenCalled();
    expect(document.querySelector('[data-leave-status]')?.textContent).toBe('You left “Ed”.');
  });
});

describe('focus (v0.25.8, ruling A-2)', () => {
  it('Cancel puts focus back on the tile\'s Leave, as Delete\'s Cancel does', () => {
    renderTab();
    fireEvent.click(slotButton('Ed'));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(leaveButton('Ed'));
  });

  it('a refused Leave puts focus back on the tile\'s Leave, and the refusal is shown', async () => {
    h.list.leaveProject.mockRejectedValue(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
    renderTab();
    fireEvent.click(slotButton('View'));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave project' }));
    });
    expect(screen.getByRole('alert').textContent).toContain('You couldn’t leave “View”: the server refused it. Nothing was changed.');
    expect(document.activeElement).toBe(leaveButton('View'));
  });

  it('a made Leave moves focus as a Delete does: to the next tile\'s name', async () => {
    renderTab();
    fireEvent.click(slotButton('Ed'));
    await act(async () => {
      fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Leave project' }));
    });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Open CFD for View (View only)');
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
