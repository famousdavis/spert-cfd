// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.25.3 (WI-3): the invitation claim. The emailVerified guard is gone (Firebase marks every microsoft.com sign-in
// unverified), the kill switch and the Functions guard stay, and the answer is reported through exactly one window
// event: rows as `spert:models-changed` (unchanged), no rows or a refusal as `spert:invite-claim-settled`. It never
// throws synchronously (ruling R11), and only `functions/failed-precondition` is logged at debug.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { User } from 'firebase/auth';

const h = vi.hoisted(() => ({
  enabled: true,
  functions: {} as object | null,
  call: vi.fn(),
}));
vi.mock('@/lib/feature-flags', () => ({
  get INVITATIONS_ENABLED() {
    return h.enabled;
  },
}));
vi.mock('@/lib/firebase', () => ({
  get functions() {
    return h.functions;
  },
}));
vi.mock('@/lib/callables', () => ({ callClaimPendingInvitations: () => h.call() }));

import { claimPendingInvitationsAndNotify, CLAIM_DOWNGRADED_CODE } from '../claim-pending-invitations';
import { INVITE_CLAIM_SETTLED_EVENT } from '../invite-claim-event';

/** The fields of firebase/auth's `User` this module reads, as Firebase gives them for a Microsoft work sign-in. */
const microsoftUser = (email: string | null = 'student@ufl.edu') =>
  ({ uid: 'u1', email, emailVerified: false, providerData: [{ providerId: 'microsoft.com' }] }) as unknown as User;
const googleUser = () =>
  ({ uid: 'u2', email: 'g@example.com', emailVerified: true, providerData: [{ providerId: 'google.com' }] }) as unknown as User;

let events: Array<{ type: string; detail: unknown }>;
const record = (e: Event) => events.push({ type: e.type, detail: (e as CustomEvent).detail });
const flush = () => new Promise((r) => setTimeout(r, 0));
const codeError = (code: string) => Object.assign(new Error('server words the banner must never show'), { code });

beforeEach(() => {
  h.enabled = true;
  h.functions = {};
  h.call.mockReset();
  events = [];
  window.addEventListener('spert:models-changed', record);
  window.addEventListener('spert:invite-claim-settled', record);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});
afterEach(() => {
  window.removeEventListener('spert:models-changed', record);
  window.removeEventListener('spert:invite-claim-settled', record);
  vi.restoreAllMocks();
});

describe('who reaches the callable', () => {
  it('calls it for a Microsoft sign-in that Firebase marks unverified (the deleted emailVerified guard)', async () => {
    h.call.mockResolvedValue({ claimed: [] });
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(h.call).toHaveBeenCalledTimes(1);
  });

  it('calls it for a verified Google sign-in (control)', async () => {
    h.call.mockResolvedValue({ claimed: [] });
    claimPendingInvitationsAndNotify(googleUser());
    await flush();
    expect(h.call).toHaveBeenCalledTimes(1);
  });

  it('the kill switch off: no call, and nothing dispatched', async () => {
    h.enabled = false;
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(h.call).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });

  it('no Functions instance: no call, and nothing dispatched (not a failure with code "unknown")', async () => {
    h.functions = null;
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(h.call).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe('one event per answer', () => {
  it('rows: spert:models-changed with every app\'s rows, unfiltered and unchanged; no settled event', async () => {
    const claimed = [
      { appId: 'spertcfd', modelId: 'p1', modelName: 'Team board' },
      { appId: 'spertstorymap', modelId: 's1', modelName: 'Map' },
    ];
    h.call.mockResolvedValue({ claimed });
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(events).toEqual([{ type: 'spert:models-changed', detail: { claimed } }]);
  });

  it('no rows: settled "none" with the signed-in address, once; no models-changed', async () => {
    h.call.mockResolvedValue({ claimed: [] });
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(events).toEqual([{ type: 'spert:invite-claim-settled', detail: { outcome: 'none', email: 'student@ufl.edu' } }]);
  });

  it('no rows, and no address or an empty one: email null', async () => {
    h.call.mockResolvedValue({ claimed: [] });
    claimPendingInvitationsAndNotify(microsoftUser(null));
    claimPendingInvitationsAndNotify(microsoftUser(''));
    await flush();
    expect(events.map((e) => e.detail)).toEqual([
      { outcome: 'none', email: null },
      { outcome: 'none', email: null },
    ]);
  });

  it('an answer with no body settles as "none"', async () => {
    h.call.mockResolvedValue(undefined);
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(events).toEqual([{ type: 'spert:invite-claim-settled', detail: { outcome: 'none', email: 'student@ufl.edu' } }]);
  });

  it('a rejection: settled "error" with its code, exactly once, logged as an error with the code only', async () => {
    h.call.mockRejectedValue(codeError('functions/internal'));
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(events).toEqual([{ type: 'spert:invite-claim-settled', detail: { outcome: 'error', code: 'functions/internal' } }]);
    expect(console.error).toHaveBeenCalledWith('claimPendingInvitations failed:', 'functions/internal');
  });

  it('a rejection with no code settles as "unknown"', async () => {
    h.call.mockRejectedValue(new Error('network'));
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(events).toEqual([{ type: 'spert:invite-claim-settled', detail: { outcome: 'error', code: 'unknown' } }]);
  });

  it('the event name is the suite\'s', () => {
    expect(INVITE_CLAIM_SETTLED_EVENT).toBe('spert:invite-claim-settled');
  });
});

describe('the debug downgrade is exactly one code wide', () => {
  it('functions/failed-precondition is logged at debug, not as an error, and still settles', async () => {
    expect(CLAIM_DOWNGRADED_CODE).toBe('functions/failed-precondition');
    h.call.mockRejectedValue(codeError('functions/failed-precondition'));
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(console.debug).toHaveBeenCalledWith('claimPendingInvitations refused:', 'functions/failed-precondition');
    expect(console.error).not.toHaveBeenCalled();
    expect(events).toHaveLength(1);
  });

  it('functions/unauthenticated is logged as an error (positive control)', async () => {
    h.call.mockRejectedValue(codeError('functions/unauthenticated'));
    claimPendingInvitationsAndNotify(microsoftUser());
    await flush();
    expect(console.error).toHaveBeenCalledWith('claimPendingInvitations failed:', 'functions/unauthenticated');
    expect(console.debug).not.toHaveBeenCalled();
  });
});

describe('never throws synchronously (R11)', () => {
  it('a callable wrapper that throws before its promise exists is settled as a rejection', async () => {
    h.call.mockImplementation(() => {
      throw codeError('functions/internal');
    });
    expect(() => claimPendingInvitationsAndNotify(microsoftUser())).not.toThrow();
    await flush();
    expect(events).toEqual([{ type: 'spert:invite-claim-settled', detail: { outcome: 'error', code: 'functions/internal' } }]);
  });
});
