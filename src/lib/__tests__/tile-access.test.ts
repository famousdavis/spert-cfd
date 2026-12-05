// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// v0.18.0 (DASH26 O11, R9, D4, O5): what a tile offers, from the list item.
// Badges and gates are cloud-only; a role not known yet gates nothing.

import { describe, it, expect } from 'vitest';
import { leaveOffered, tileAccess, OWNER_ONLY_DELETE_REASON, VIEW_ONLY_REASON } from '../tile-access';

const OPEN = { badge: null, showShare: false, deleteBlockedReason: null, editBlockedReason: null };

describe('tileAccess', () => {
  it.each([
    ['owner', 3], ['editor', 3], ['viewer', 3], [undefined, undefined],
  ] as const)('local mode gates nothing and shows no badge (role %s, %s members)', (role, members) => {
    // A kept local copy of a shared cloud project still stores owner and members.
    expect(tileAccess('local', role, members)).toEqual(OPEN);
  });

  it('cloud, role not known yet (a project this browser is still creating): nothing gated, no Share, no badge', () => {
    expect(tileAccess('cloud', undefined, 2)).toEqual(OPEN);
  });

  it('cloud owner alone: Share, no badge', () => {
    expect(tileAccess('cloud', 'owner', 1)).toEqual({ ...OPEN, showShare: true });
  });

  it('cloud owner with members: Share and "Shared"', () => {
    expect(tileAccess('cloud', 'owner', 2)).toEqual({ ...OPEN, showShare: true, badge: 'Shared' });
  });

  it('cloud editor: "Shared", no Share, Delete disabled with the owner-only reason', () => {
    expect(tileAccess('cloud', 'editor', 2)).toEqual({ ...OPEN, badge: 'Shared', deleteBlockedReason: OWNER_ONLY_DELETE_REASON });
  });

  it('cloud viewer: "View only" alone, Delete and Edit disabled with their reasons', () => {
    expect(tileAccess('cloud', 'viewer', 3)).toEqual({
      badge: 'View only', showShare: false, deleteBlockedReason: OWNER_ONLY_DELETE_REASON, editBlockedReason: VIEW_ONLY_REASON,
    });
  });
});

// v0.25.7 (A-01): Leave exists, so the disabled Delete's reason points at it
// (Orch-A01's ruling R4). Pinned as text: the tests above compare by the constant.
describe('the disabled Delete reason (v0.25.7)', () => {
  it('says to leave the project, not to ask the owner', () => {
    expect(OWNER_ONLY_DELETE_REASON).toBe("Only the project's owner can delete it. To take it off your list, leave it.");
  });
});

// v0.25.7 (A-01): Leave's gate. A member (a role is set only for a key of
// `members` with one of the three roles) who is NOT the owner FIELD.
describe('leaveOffered', () => {
  const ME = 'me';
  it("an editor and a viewer of someone else's project: offered", () => {
    expect(leaveOffered('cloud', { role: 'editor', owner: 'them' }, ME)).toBe(true);
    expect(leaveOffered('cloud', { role: 'viewer', owner: 'them' }, ME)).toBe(true);
  });

  it('the owner field: never, whatever the role', () => {
    expect(leaveOffered('cloud', { role: 'owner', owner: ME }, ME)).toBe(false);
    expect(leaveOffered('cloud', { role: 'editor', owner: ME }, ME)).toBe(false);
  });

  it('the role owner without the owner field: offered (keyed on the field, not the role)', () => {
    expect(leaveOffered('cloud', { role: 'owner', owner: 'them' }, ME)).toBe(true);
  });

  it('local mode: never, even for a kept cloud copy that carries a role and an owner', () => {
    expect(leaveOffered('local', { role: 'editor', owner: 'them' }, ME)).toBe(false);
  });

  it('a role or an owner not known: not offered', () => {
    expect(leaveOffered('cloud', { owner: 'them' }, ME)).toBe(false);
    expect(leaveOffered('cloud', { role: 'editor' }, ME)).toBe(false);
  });
});
