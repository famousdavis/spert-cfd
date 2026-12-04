// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// v0.25.4 (PB E2): what the sharing window shows for each member. The email is
// bound to the account by the rules (landing v2.15.13, A-03); the name is the
// member's own choice, so a name must never hide the email.

import { describe, it, expect } from 'vitest';
import { memberIdentity } from '../member-identity';

const ME = 'me-uid';
const THEM = 'them-uid';

describe('memberIdentity', () => {
  it('shows the current user as "You", with no email line', () => {
    expect(memberIdentity(ME, ME, { displayName: 'Me Myself', email: 'me@example.test' })).toEqual({
      primary: 'You',
      secondary: null,
    });
  });

  it('shows a name with the email beneath it', () => {
    expect(
      memberIdentity(THEM, ME, { displayName: 'Alice Smith', email: 'alice@example.test' }),
    ).toEqual({ primary: 'Alice Smith', secondary: 'alice@example.test' });
  });

  it('shows the email once when the name is the email, whatever the case', () => {
    expect(
      memberIdentity(THEM, ME, { displayName: 'Alice@Example.TEST', email: 'alice@example.test' }),
    ).toEqual({ primary: 'alice@example.test', secondary: null });
  });

  it('shows the email when there is no name', () => {
    expect(memberIdentity(THEM, ME, { displayName: '', email: 'alice@example.test' })).toEqual({
      primary: 'alice@example.test',
      secondary: null,
    });
  });

  it('treats a name of only whitespace as no name', () => {
    expect(memberIdentity(THEM, ME, { displayName: '   ', email: 'alice@example.test' })).toEqual({
      primary: 'alice@example.test',
      secondary: null,
    });
  });

  it('shows the name alone when there is no email', () => {
    expect(memberIdentity(THEM, ME, { displayName: 'Alice Smith', email: '' })).toEqual({
      primary: 'Alice Smith',
      secondary: null,
    });
  });

  it('shows the uid when there is neither, or no profile at all', () => {
    expect(memberIdentity(THEM, ME, { displayName: '', email: '' })).toEqual({
      primary: THEM,
      secondary: null,
    });
    expect(memberIdentity(THEM, ME, undefined)).toEqual({ primary: THEM, secondary: null });
  });

  it('never shows "You" when no one is signed in', () => {
    expect(memberIdentity(THEM, undefined, undefined).primary).toBe(THEM);
    expect(memberIdentity(THEM, null, { displayName: 'Alice', email: 'a@example.test' }).primary).toBe('Alice');
  });
});
