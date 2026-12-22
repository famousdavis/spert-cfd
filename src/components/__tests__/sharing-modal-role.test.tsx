// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.25.2: a role change in the sharing window goes through the driver's
// fresh-read transaction (`changeMemberRole`), never a write of the window's
// own copy of `members`. That copy can hold someone removed since it was read
// (by the owner elsewhere, or by an account deletion); the old merge write of
// the whole copy brought them back with their old role. The driver's side is
// measured on the emulator (emulator-tests/member-role.test.ts).

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({
  changeMemberRole: vi.fn<(projectId: string, userId: string, role: string) => Promise<void>>(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
}));

const OWNER = 'owner-uid';
const EDITOR = 'editor-uid';
/** Still in the window's copy; removed on the server since it was read. */
const REMOVED = 'removed-uid';

const staleProject = {
  id: 'p1',
  name: 'Shared',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  workflow: [],
  snapshots: [],
  settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  owner: OWNER,
  members: { [OWNER]: 'owner', [EDITOR]: 'editor', [REMOVED]: 'viewer' },
};

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { uid: OWNER, displayName: 'Owner', email: 'owner@example.test' } }),
}));
vi.mock('@/contexts/storage-context', () => ({
  useStorage: () => ({
    mode: 'cloud',
    driver: {
      mode: 'cloud',
      loadProject: async () => staleProject,
      onProjectChange: () => () => {},
      listPendingInvites: async () => [],
      changeMemberRole: h.changeMemberRole,
    },
  }),
}));
vi.mock('@/lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), setDoc: h.setDoc, updateDoc: h.updateDoc }));
vi.mock('@/lib/callables', () => ({ callSendInvitationEmail: vi.fn(), callRevokeInvite: vi.fn(), callResendInvite: vi.fn() }));
vi.mock('@/lib/use-member-profiles', () => ({ useMemberProfiles: () => ({}) }));
vi.mock('@/components/pending-invites-list', () => ({ PendingInvitesList: () => null }));

import { SharingModal } from '../sharing-modal';

/** Every payload any Firestore write in the window was given. */
function directWrites(): unknown[] {
  return [...h.setDoc.mock.calls, ...h.updateDoc.mock.calls];
}

async function openAndChangeEditorToViewer() {
  render(<SharingModal projectId="p1" onClose={() => {}} />);
  const select = await screen.findByLabelText(`Role for ${EDITOR}`);
  fireEvent.change(select, { target: { value: 'viewer' } });
}

beforeEach(() => {
  h.changeMemberRole.mockReset();
  h.setDoc.mockReset();
  h.updateDoc.mockReset();
});

describe('the sharing window: changing a role', () => {
  it('asks the driver for that one member, and writes no copy of members itself', async () => {
    h.changeMemberRole.mockResolvedValue(undefined);
    await openAndChangeEditorToViewer();

    // Wait for the change to leave the window, by either route.
    await waitFor(() =>
      expect(h.changeMemberRole.mock.calls.length + directWrites().length).toBeGreaterThan(0),
    );
    // The window's copy still holds REMOVED: nothing it writes may name them.
    expect(JSON.stringify(directWrites())).not.toContain(REMOVED);
    expect(directWrites()).toEqual([]);
    expect(h.changeMemberRole).toHaveBeenCalledWith('p1', EDITOR, 'viewer');
    expect(h.changeMemberRole).toHaveBeenCalledTimes(1);
  });

  it("shows the driver's refusal in the window", async () => {
    h.changeMemberRole.mockRejectedValue(
      new Error('This person is no longer on the project, so their role was not changed.'),
    );
    await openAndChangeEditorToViewer();

    expect(
      await screen.findByText('This person is no longer on the project, so their role was not changed.'),
    ).toBeTruthy();
  });

  it('keeps the old words for a failure that is not an Error', async () => {
    h.changeMemberRole.mockRejectedValue('offline');
    await openAndChangeEditorToViewer();

    expect(await screen.findByText('Failed to change role')).toBeTruthy();
  });

  // ACCT26 (U2): offline with the sign-in run out, the SDK's words are "Firebase: Error (auth/network-request-failed).".
  it("shows the old words, not the SDK's, when the sign-in could not be renewed", async () => {
    h.changeMemberRole.mockRejectedValue(
      Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), { code: 'auth/network-request-failed' }),
    );
    await openAndChangeEditorToViewer();

    expect(await screen.findByText('Failed to change role')).toBeTruthy();
    expect(screen.queryByText(/Firebase/)).toBeNull();
  });
});
