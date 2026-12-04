// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.25.4 (PB E2): each member row shows the name with the email beneath it.
// The rules bind a profile's email to the signed-in account (landing v2.15.13,
// A-03); a name is self-chosen. Before this the row showed
// `displayName || email || uid`, so anyone with a name showed no email, and an
// owner could not tell a colleague from someone named after one. The role and
// Remove controls are named for the person, never a raw uid.

import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

const OWNER = 'owner-uid';
const NAMED = 'named-uid';
const EMAIL_ONLY = 'email-only-uid';
const NEITHER = 'neither-uid';

const project = {
  id: 'p1',
  name: 'Shared',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  workflow: [],
  snapshots: [],
  settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  owner: OWNER,
  members: { [OWNER]: 'owner', [NAMED]: 'editor', [EMAIL_ONLY]: 'viewer', [NEITHER]: 'viewer' },
};

const profiles = {
  [OWNER]: { displayName: 'Owner Person', email: 'owner@example.test' },
  [NAMED]: { displayName: 'Alice Smith', email: 'alice@example.test' },
  [EMAIL_ONLY]: { displayName: '', email: 'bob@example.test' },
};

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
    },
  }),
}));
vi.mock('@/lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ doc: vi.fn(), setDoc: vi.fn(), updateDoc: vi.fn() }));
vi.mock('@/lib/callables', () => ({ callSendInvitationEmail: vi.fn(), callRevokeInvite: vi.fn(), callResendInvite: vi.fn() }));
vi.mock('@/lib/use-member-profiles', () => ({ useMemberProfiles: () => profiles }));
vi.mock('@/components/pending-invites-list', () => ({ PendingInvitesList: () => null }));

import { SharingModal } from '../sharing-modal';

/** The member row holding `text`: the bordered row around it. */
async function rowOf(text: string): Promise<HTMLElement> {
  const el = await screen.findByText(text);
  const row = el.closest('div.rounded.border');
  if (!(row instanceof HTMLElement)) throw new Error(`no member row around "${text}"`);
  return row;
}

describe('the sharing window: who each member is', () => {
  it('shows a name with the email beneath it, the email wrapped, never cut off', async () => {
    render(<SharingModal projectId="p1" onClose={() => {}} />);
    const row = await rowOf('Alice Smith');
    const email = within(row).getByText('alice@example.test');
    expect(email).not.toBe(within(row).getByText('Alice Smith'));
    expect(email.className).toContain('break-all');
    expect(email.className).not.toContain('truncate');
  });

  it('shows the email when there is no name', async () => {
    render(<SharingModal projectId="p1" onClose={() => {}} />);
    expect(await screen.findByText('bob@example.test')).toBeTruthy();
  });

  it('shows the uid when there is neither', async () => {
    render(<SharingModal projectId="p1" onClose={() => {}} />);
    expect(await screen.findByText(NEITHER)).toBeTruthy();
  });

  it('shows the current user as "You", with no email line', async () => {
    render(<SharingModal projectId="p1" onClose={() => {}} />);
    const row = await rowOf('You');
    expect(within(row).queryByText('owner@example.test')).toBeNull();
    expect(within(row).queryByText('Owner Person')).toBeNull();
  });

  it('names the role and Remove controls for the person, never a raw uid', async () => {
    render(<SharingModal projectId="p1" onClose={() => {}} />);
    expect(await screen.findByLabelText('Role for Alice Smith')).toBeTruthy();
    expect(screen.getByLabelText('Role for bob@example.test')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Alice Smith' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove bob@example.test' })).toBeTruthy();
    expect(screen.queryByLabelText(`Role for ${NAMED}`)).toBeNull();
    expect(screen.queryByLabelText(`Role for ${EMAIL_ONLY}`)).toBeNull();
  });
});
