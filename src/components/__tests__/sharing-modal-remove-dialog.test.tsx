// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.25.6: the removal confirmation names the member it will remove, as the
// row the owner clicked shows them (`memberIdentity`, PB E2). Before this it
// read only "This person will lose access to the project.", so an owner who
// clicked the wrong row could not see that before confirming. The name sits
// on its own line and the email beneath it in the row's classes: the name is
// self-chosen, only the email is bound to the account (landing v2.15.13).

import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';

const OWNER = 'owner-uid';
const NAMED = 'named-uid';
const EMAIL_ONLY = 'email-only-uid';
const NEITHER = 'neither-uid';
const SAME = 'same-uid';

const project = {
  id: 'p1',
  name: 'Shared',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  workflow: [],
  snapshots: [],
  settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  owner: OWNER,
  members: {
    [OWNER]: 'owner',
    [NAMED]: 'editor',
    [EMAIL_ONLY]: 'viewer',
    [NEITHER]: 'viewer',
    [SAME]: 'editor',
  },
};

const profiles = {
  [OWNER]: { displayName: 'Owner Person', email: 'owner@example.test' },
  [NAMED]: { displayName: 'Alice Smith', email: 'alice@example.test' },
  [EMAIL_ONLY]: { displayName: '', email: 'bob@example.test' },
  // A name equal to the email, ignoring case: the email once.
  [SAME]: { displayName: 'Carol@Example.test', email: 'carol@example.test' },
};

const removeCollaborator = vi.fn(async () => {});

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({ user: { uid: OWNER, displayName: 'Owner Person', email: 'owner@example.test' } }),
}));
vi.mock('@/contexts/storage-context', () => ({
  useStorage: () => ({
    mode: 'cloud',
    driver: {
      mode: 'cloud',
      loadProject: async () => project,
      onProjectChange: () => () => {},
      listPendingInvites: async () => [],
      changeMemberRole: vi.fn(),
      removeCollaborator,
    },
  }),
}));
vi.mock('@/lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn() }));
vi.mock('@/lib/callables', () => ({ callSendInvitationEmail: vi.fn(), callRevokeInvite: vi.fn(), callResendInvite: vi.fn() }));
vi.mock('@/lib/use-member-profiles', () => ({ useMemberProfiles: () => profiles }));
vi.mock('@/components/pending-invites-list', () => ({ PendingInvitesList: () => null }));

import { SharingModal } from '../sharing-modal';

const SENTENCE = 'This person will lose access to the project.';

/** Click the Remove button named `name` and return the confirmation dialog. */
async function openRemove(name: string): Promise<HTMLElement> {
  render(<SharingModal projectId="p1" onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: `Remove ${name}` }));
  const dialog = screen.getByRole('alertdialog');
  expect(within(dialog).getByText('Remove collaborator')).toBeTruthy();
  expect(within(dialog).getByText(SENTENCE)).toBeTruthy();
  return dialog;
}

describe('the removal confirmation names the member', () => {
  it('shows the name, with the email beneath it, wrapped and never cut off', async () => {
    const dialog = await openRemove('Alice Smith');
    const name = within(dialog).getByText('Alice Smith');
    const email = within(dialog).getByText('alice@example.test');
    expect(email).not.toBe(name);
    expect(name.className).toContain('break-words');
    expect(name.className).not.toContain('truncate');
    expect(email.className).toContain('break-all');
    expect(email.className).not.toContain('truncate');
    // The name comes first, the email beneath it.
    expect(name.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the email once when there is no name', async () => {
    const dialog = await openRemove('bob@example.test');
    expect(within(dialog).getAllByText('bob@example.test')).toHaveLength(1);
  });

  it('shows the uid, as the row does, when there is neither', async () => {
    const dialog = await openRemove(NEITHER);
    expect(within(dialog).getAllByText(NEITHER)).toHaveLength(1);
  });

  it('shows the email once when the name equals it', async () => {
    const dialog = await openRemove('carol@example.test');
    expect(within(dialog).getAllByText('carol@example.test')).toHaveLength(1);
    expect(within(dialog).queryByText('Carol@Example.test')).toBeNull();
  });

  it('removes the member whose row was clicked', async () => {
    removeCollaborator.mockClear();
    const dialog = await openRemove('Alice Smith');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(removeCollaborator).toHaveBeenCalledWith('p1', NAMED);
    expect(removeCollaborator).toHaveBeenCalledTimes(1);
  });

  // ACCT26 (U2): offline with the sign-in run out, the SDK's words are "Firebase: Error (auth/network-request-failed).".
  it.each([
    ['auth/network-request-failed', 'Firebase: Error (auth/network-request-failed).', 'Failed to remove member'],
    ['unavailable', 'Failed to get document because the client is offline.', 'Failed to get document because the client is offline.'],
    [undefined, 'Only the project owner can remove members.', 'Only the project owner can remove members.'],
  ])('a failed removal (%s) says so in the window', async (code, message, shown) => {
    removeCollaborator.mockRejectedValueOnce(Object.assign(new Error(message), { code }));
    const dialog = await openRemove('Alice Smith');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText(shown)).toBeTruthy();
  });
});
