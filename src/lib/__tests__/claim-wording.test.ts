// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// v0.25.3 (WI-3): what the invitation banner says about a claim. The wording is the WI-3 plan's §3.4 with rulings R4
// (codes with their `functions/` prefix; de-duplicated apps, "A and B", plural), R5 (an unknown id shown raw), R13 in
// CFD's labels and R15 (outcome 3 covers a person who has already accepted).

import { describe, it, expect } from 'vitest';
import {
  THIS_APP_ID,
  APP_NAMES_BY_APP_ID,
  appDisplayName,
  listNames,
  claimedLocalHint,
  claimedElsewhereMessage,
  claimNoneMessage,
  claimErrorMessage,
  describeClaimFailure,
  CLAIM_TIMEOUT_MESSAGE,
  CLAIMING_MESSAGE,
} from '../claim-wording';
import { APP_ID } from '../constants';

const TEMPORARY =
  'A temporary problem stopped the invitation from being accepted. Open the link from your invitation email to try again — the invitation is still pending.';

describe('the app ids', () => {
  it('this app is the callable\'s "spertcfd", not the consent id', () => {
    expect(THIS_APP_ID).toBe('spertcfd');
    expect(APP_ID).toBe('spert-cfd');
    expect(THIS_APP_ID).not.toBe(APP_ID);
  });

  it('the map is landing\'s APP_NAMES_BY_APP_ID at da59618', () => {
    expect(APP_NAMES_BY_APP_ID).toEqual({
      spertahp: 'SPERT AHP',
      spertcfd: 'SPERT CFD',
      ganttapp: 'GanttApp',
      spertforecaster: 'SPERT Forecaster',
      spertstorymap: 'SPERT Story Map',
      spertscheduler: 'SPERT Scheduler',
      myscrumbudget: 'MyScrumBudget',
    });
  });

  it('an id the map does not know is shown raw (R5), including the consent id and Object.prototype names', () => {
    expect(appDisplayName('spertstorymap')).toBe('SPERT Story Map');
    expect(appDisplayName('spert-cfd')).toBe('spert-cfd');
    expect(appDisplayName('constructor')).toBe('constructor');
  });
});

describe('the sentences', () => {
  it('lists names as "A", "A and B", "A, B and C"', () => {
    expect(listNames([])).toBe('');
    expect(listNames(['A'])).toBe('A');
    expect(listNames(['A', 'B'])).toBe('A and B');
    expect(listNames(['A', 'B', 'C'])).toBe('A, B and C');
  });

  it('the waiting state', () => {
    expect(CLAIMING_MESSAGE).toBe('Verifying invitation…');
  });

  it('outcome 1\'s local-mode hint, in CFD\'s labels (R13)', () => {
    expect(claimedLocalHint(1)).toBe('Switch to Cloud Storage in Settings → Storage to view it.');
    expect(claimedLocalHint(2)).toBe('Switch to Cloud Storage in Settings → Storage to view them.');
  });

  it('outcome 2: one app, and several', () => {
    expect(claimedElsewhereMessage(['SPERT Story Map'])).toBe(
      'Your invitation was accepted in SPERT Story Map, not in SPERT CFD. Open SPERT Story Map to see it.',
    );
    expect(claimedElsewhereMessage(['SPERT Story Map', 'GanttApp'])).toBe(
      'Your invitation was accepted in SPERT Story Map and GanttApp, not in SPERT CFD. Open those apps to see them.',
    );
  });

  it('outcome 3 (R15), with an address, and without one', () => {
    const tail =
      'If you have already accepted it, you should already have access. Otherwise, check that this is the address the invitation was sent to, or ask the person who invited you to send a new one.';
    expect(claimNoneMessage('student@ufl.edu')).toBe(`No pending invitation was found for student@ufl.edu. ${tail}`);
    expect(claimNoneMessage(null)).toBe(`No pending invitation was found for the account you signed in with. ${tail}`);
    expect(claimNoneMessage('')).toBe(claimNoneMessage(null));
  });

  it('outcome 4, by code with its functions/ prefix', () => {
    expect(claimErrorMessage('functions/failed-precondition')).toBe(
      "Invitations can't be accepted with this sign-in method because its email address isn't verified. Sign in with Google or Microsoft instead.",
    );
    expect(claimErrorMessage('functions/unauthenticated')).toBe(
      'Your session expired before the invitation could be accepted. Sign in again, then open the link from your invitation email.',
    );
    for (const code of ['functions/unavailable', 'functions/internal', 'functions/deadline-exceeded']) {
      expect(claimErrorMessage(code), code).toBe(TEMPORARY);
    }
  });

  it('an unmapped code, a bare code, or a prototype name gets outcome 5\'s wording, never the server\'s message', () => {
    for (const code of ['unknown', 'internal', 'functions/permission-denied', 'constructor', 'toString']) {
      expect(claimErrorMessage(code), code).toBe(CLAIM_TIMEOUT_MESSAGE);
    }
    expect(CLAIM_TIMEOUT_MESSAGE).toBe(
      "We couldn't confirm your invitation. Check your connection, then open the link from your invitation email to try again.",
    );
  });

  it('describeClaimFailure: the timer, no rows, and a refusal', () => {
    expect(describeClaimFailure(null)).toBe(CLAIM_TIMEOUT_MESSAGE);
    expect(describeClaimFailure({ outcome: 'none', email: 'a@b.c' })).toBe(claimNoneMessage('a@b.c'));
    expect(describeClaimFailure({ outcome: 'error', code: 'functions/internal' })).toBe(TEMPORARY);
  });
});
