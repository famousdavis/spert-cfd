// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.25.7 (A-01): Leave project's words (Orch-A01's rulings, 2026-12-05),
// the one ‹reason› table for every SPERT® app, and the local driver's refusal.

import { describe, it, expect, beforeEach } from 'vitest';
import {
  LEAVE_CONFIRM_TITLE,
  LeaveRefusedError,
  leaveConfirmBody,
  leaveFailedText,
  leaveFailureReason,
  leftText,
} from '../leave-project';
import { createLocalStorageDriver } from '../local-storage-driver';

describe('the reason table', () => {
  it.each([
    [new LeaveRefusedError('not-member'), 'you are no longer a member of it'],
    [new LeaveRefusedError('owner'), 'you are its owner'],
    [Object.assign(new Error('x'), { code: 'permission-denied' }), 'the server refused it'],
    [Object.assign(new Error('x'), { code: 'unavailable' }), 'the server could not be reached'],
    [Object.assign(new Error('x'), { code: 'aborted' }), 'something went wrong'],
    [new Error('plain'), 'something went wrong'],
    [null, 'something went wrong'],
    [undefined, 'something went wrong'],
  ])('%s → %s', (err, reason) => {
    expect(leaveFailureReason(err)).toBe(reason);
  });
});

describe('the words', () => {
  it('confirmation, after, and a refusal', () => {
    expect(LEAVE_CONFIRM_TITLE).toBe('Leave this project?');
    expect(leaveConfirmBody('Alpha')).toBe(
      'You will no longer see “Alpha” or be able to open it. Its owner can add you back at any time, without asking you.',
    );
    expect(leftText('Alpha')).toBe('You left “Alpha”.');
    expect(leaveFailedText('Alpha', Object.assign(new Error('x'), { code: 'permission-denied' }))).toBe(
      'You couldn’t leave “Alpha”: the server refused it. Nothing was changed.',
    );
  });
});

describe('local mode', () => {
  beforeEach(() => localStorage.clear());

  it('the local driver refuses a Leave, never a silent success, and keeps the project', async () => {
    const driver = createLocalStorageDriver();
    const now = new Date().toISOString();
    await driver.createProject({
      id: 'p1', name: 'Mine', createdAt: now, updatedAt: now, snapshots: [],
      workflow: [
        { id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
        { id: 'done', name: 'Done', color: '#22c55e', category: 'done', order: 1 },
      ],
      settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
    });
    await expect(driver.leaveProject('p1')).rejects.toThrow();
    expect((await driver.loadProjectList()).map((p) => p.id)).toEqual(['p1']);
  });
});
