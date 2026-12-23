// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What the CSV import stores, pinned at v0.27.1, before it learned to warn
 * about what it stores (v0.27.2). The warnings change nothing here: this file
 * passed on v0.27.1's csv.ts, and a failure means the import now stores
 * something else.
 */

import { describe, it, expect } from 'vitest';
import { applyCSVImport, parseCSV, suggestMapping, type ColumnTarget } from '../csv';
import type { Snapshot, WorkflowState } from '@/types';

const workflow: WorkflowState[] = [
  { id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
  { id: 'dev', name: 'In Dev', color: '#3b82f6', category: 'active', order: 1 },
  { id: 'testing', name: 'Testing', color: '#f59e0b', category: 'active', order: 2 },
  { id: 'done', name: 'Done', color: '#22c55e', category: 'done', order: 3 },
];
const stateIds = workflow.map((s) => s.id);

/** The snapshots stored for a file, mapped as the dialog suggests unless told otherwise */
function stored(text: string, existing: Snapshot[] = [], mapping?: ColumnTarget[]): Snapshot[] {
  const parsed = parseCSV(text);
  const map = mapping ?? suggestMapping(parsed.headers, workflow);
  return applyCSVImport(parsed, map, existing, stateIds).snapshots;
}

describe('CSV import — the values stored, unchanged since v0.27.1', () => {
  it.each([
    ['a blank', '', 0],
    ['text', 'abc', 0],
    ['a negative number', '-3', 0],
    ['a whole number written with a decimal', '5.0', 5],
    ['a plus sign', '+4', 4],
    ['leading zeros', '007', 7],
    ['a thousands comma, in quotes', '"1,234"', 1],
    ['a number, then text', '12abc', 12],
    ['a decimal', '3.7', 3],
    ['an exponent', '1e3', 1],
    ['a plain whole number', '12', 12],
    ['zero', '0', 0],
  ])('%s: %s', (_what, cell, value) => {
    expect(stored(`Date,Backlog,In Dev,Testing,Done\n2026-10-08,1,${cell},2,3`)).toEqual([
      { date: '2026-10-08', counts: { backlog: 1, dev: value, testing: 2, done: 3 } },
    ]);
  });

  it('a short row: the cells it does not have are 0', () => {
    expect(stored('Date,Backlog,In Dev,Testing,Done\n2026-10-08,9,4')).toEqual([
      { date: '2026-10-08', counts: { backlog: 9, dev: 4, testing: 0, done: 0 } },
    ]);
  });

  it('a state the file leaves out is 0, on a new date and on one the project has', () => {
    const existing: Snapshot[] = [
      { date: '2026-10-07', counts: { backlog: 9, dev: 1, testing: 5, done: 0 } },
      { date: '2026-10-08', counts: { backlog: 8, dev: 1, testing: 6, done: 1 } },
    ];
    expect(
      stored('Date,Backlog,In Dev,Done\n2026-10-08,7,2,3\n2026-10-09,6,2,4', existing),
    ).toEqual([
      { date: '2026-10-07', counts: { backlog: 9, dev: 1, testing: 5, done: 0 } },
      { date: '2026-10-08', counts: { backlog: 7, dev: 2, testing: 0, done: 3 } },
      { date: '2026-10-09', counts: { backlog: 6, dev: 2, testing: 0, done: 4 } },
    ]);
  });

  it('two rows with one date: the last wins, whole', () => {
    expect(
      stored('Date,Backlog,In Dev,Testing,Done\n2026-10-08,9,8,7,6\n10/8/2026,1,abc,,2'),
    ).toEqual([{ date: '2026-10-08', counts: { backlog: 1, dev: 0, testing: 0, done: 2 } }]);
  });

  it('two columns mapped to one state: the last wins, even when it cannot be read', () => {
    const mapping: ColumnTarget[] = ['date', 'dev', 'dev'];
    expect(stored('Date,A,B\n2026-10-08,5,6\n2026-10-09,5,abc\n2026-10-10,5', [], mapping)).toEqual([
      { date: '2026-10-08', counts: { backlog: 0, dev: 6, testing: 0, done: 0 } },
      { date: '2026-10-09', counts: { backlog: 0, dev: 0, testing: 0, done: 0 } },
      { date: '2026-10-10', counts: { backlog: 0, dev: 0, testing: 0, done: 0 } },
    ]);
  });
});
