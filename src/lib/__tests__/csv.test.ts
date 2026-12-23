// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { describe, it, expect } from 'vitest';
import {
  snapshotsToCSV,
  parseCSV,
  suggestMapping,
  applyCSVImport,
  normalizeImportDate,
} from '../csv';
import type { Snapshot, WorkflowState } from '@/types';

const workflow: WorkflowState[] = [
  { id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
  { id: 'dev', name: 'In Dev', color: '#3b82f6', category: 'active', order: 1 },
  { id: 'done', name: 'Done', color: '#22c55e', category: 'done', order: 2 },
];

const snapshots: Snapshot[] = [
  { date: '2024-01-01', counts: { backlog: 10, dev: 0, done: 0 } },
  { date: '2024-01-02', counts: { backlog: 8, dev: 2, done: 0 } },
  { date: '2024-01-03', counts: { backlog: 5, dev: 3, done: 2 } },
];

describe('snapshotsToCSV', () => {
  it('exports with correct headers', () => {
    const csv = snapshotsToCSV(snapshots, workflow, false);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Date,Backlog,In Dev,Done');
  });

  it('exports data rows in chronological order', () => {
    const csv = snapshotsToCSV(snapshots, workflow, false);
    const lines = csv.split('\n');
    expect(lines[1]).toBe('2024-01-01,10,0,0');
    expect(lines[2]).toBe('2024-01-02,8,2,0');
    expect(lines[3]).toBe('2024-01-03,5,3,2');
  });

  it('exports newest-first when requested', () => {
    const csv = snapshotsToCSV(snapshots, workflow, true);
    const lines = csv.split('\n');
    expect(lines[1]).toContain('2024-01-03');
    expect(lines[3]).toContain('2024-01-01');
  });

  it('handles missing counts as 0', () => {
    const sparse: Snapshot[] = [
      { date: '2024-01-01', counts: { backlog: 5 } },
    ];
    const csv = snapshotsToCSV(sparse, workflow, false);
    expect(csv.split('\n')[1]).toBe('2024-01-01,5,0,0');
  });
});

describe('parseCSV', () => {
  it('parses simple CSV', () => {
    const result = parseCSV('A,B,C\n1,2,3\n4,5,6');
    expect(result.headers).toEqual(['A', 'B', 'C']);
    expect(result.rows).toEqual([['1', '2', '3'], ['4', '5', '6']]);
  });

  it('handles quoted fields with commas', () => {
    const result = parseCSV('Name,Value\n"Hello, World",42');
    expect(result.rows[0][0]).toBe('Hello, World');
    expect(result.rows[0][1]).toBe('42');
  });

  it('handles escaped quotes in quoted fields', () => {
    const result = parseCSV('Name\n"Say ""hello"""\n');
    expect(result.rows[0][0]).toBe('Say "hello"');
  });

  it('handles empty input', () => {
    const result = parseCSV('');
    expect(result.headers).toEqual(['']);
    expect(result.rows).toEqual([]);
  });

  it('handles Windows line endings', () => {
    const result = parseCSV('A,B\r\n1,2\r\n3,4');
    expect(result.rows).toHaveLength(2);
  });
});

describe('suggestMapping', () => {
  it('maps Date column automatically', () => {
    const mapping = suggestMapping(['Date', 'Backlog', 'Other'], workflow);
    expect(mapping[0]).toBe('date');
  });

  it('maps matching workflow state names', () => {
    const mapping = suggestMapping(['Date', 'Backlog', 'In Dev', 'Done'], workflow);
    expect(mapping[1]).toBe('backlog');
    expect(mapping[2]).toBe('dev');
    expect(mapping[3]).toBe('done');
  });

  it('marks unrecognized columns as skip', () => {
    const mapping = suggestMapping(['Date', 'Priority', 'Notes'], workflow);
    expect(mapping[1]).toBe('skip');
    expect(mapping[2]).toBe('skip');
  });

  it('is case-insensitive for matching', () => {
    const mapping = suggestMapping(['date', 'BACKLOG', 'in dev'], workflow);
    expect(mapping[0]).toBe('date');
    expect(mapping[1]).toBe('backlog');
    expect(mapping[2]).toBe('dev');
  });
});

describe('normalizeImportDate', () => {
  it('passes ISO dates through', () => {
    expect(normalizeImportDate('2026-10-05')).toBe('2026-10-05');
  });

  it('converts US M/D/YYYY to ISO, month first', () => {
    expect(normalizeImportDate('10/5/2026')).toBe('2026-10-05');
    expect(normalizeImportDate('5/10/2026')).toBe('2026-05-10');
    expect(normalizeImportDate('01/09/2026')).toBe('2026-01-09');
  });

  it('trims surrounding whitespace', () => {
    expect(normalizeImportDate('  10/5/2026 ')).toBe('2026-10-05');
  });

  it('rejects a month above 12, so day-first dates are not silently accepted', () => {
    expect(normalizeImportDate('13/10/2026')).toBeNull();
  });

  it('rejects dates that do not exist', () => {
    expect(normalizeImportDate('2/30/2026')).toBeNull();
    expect(normalizeImportDate('2026-02-30')).toBeNull();
  });

  it('rejects a stray character after the date', () => {
    expect(normalizeImportDate("10/13/2026'")).toBeNull();
  });

  it('rejects shapes parseISO accepts but snapshots cannot store', () => {
    for (const raw of ['20261005', '2026-10', '2026', '2026-W40', '2026-10-05T10:00']) {
      expect(normalizeImportDate(raw)).toBeNull();
    }
  });

  it('rejects blank and missing cells', () => {
    expect(normalizeImportDate('')).toBeNull();
    expect(normalizeImportDate(undefined)).toBeNull();
  });
});

describe('applyCSVImport', () => {
  it('imports rows with correct mapping', () => {
    const parsed = parseCSV('Date,Backlog,In Dev,Done\n2024-02-01,5,3,2');
    const mapping = suggestMapping(parsed.headers, workflow);
    const stateIds = workflow.map((s) => s.id);

    const result = applyCSVImport(parsed, mapping, [], stateIds);
    expect(result.importedCount).toBe(1);
    expect(result.snapshots).toHaveLength(1);
    expect(result.snapshots[0].counts.backlog).toBe(5);
    expect(result.snapshots[0].counts.dev).toBe(3);
  });

  it('merges with existing snapshots', () => {
    const parsed = parseCSV('Date,Backlog,In Dev,Done\n2024-01-04,3,4,3');
    const mapping = suggestMapping(parsed.headers, workflow);
    const stateIds = workflow.map((s) => s.id);

    const result = applyCSVImport(parsed, mapping, snapshots, stateIds);
    expect(result.snapshots).toHaveLength(4);
    expect(result.overwrittenCount).toBe(0);
  });

  it('overwrites existing dates', () => {
    const parsed = parseCSV('Date,Backlog,In Dev,Done\n2024-01-01,99,0,0');
    const mapping = suggestMapping(parsed.headers, workflow);
    const stateIds = workflow.map((s) => s.id);

    const result = applyCSVImport(parsed, mapping, snapshots, stateIds);
    expect(result.overwrittenCount).toBe(1);
    const overwritten = result.snapshots.find((s) => s.date === '2024-01-01');
    expect(overwritten?.counts.backlog).toBe(99);
  });

  it('skips rows with invalid dates', () => {
    const parsed = parseCSV('Date,Backlog\nbaddate,5\n2024-01-05,3');
    const mapping = suggestMapping(parsed.headers, workflow);
    const stateIds = workflow.map((s) => s.id);

    const result = applyCSVImport(parsed, mapping, [], stateIds);
    expect(result.importedCount).toBe(1);
    expect(result.skippedCount).toBe(1);
    expect(result.skippedDates).toEqual(['baddate']);
  });

  it('imports a CSV re-saved by Excel with US dates, storing ISO dates', () => {
    const parsed = parseCSV(
      "Date,Backlog,In Dev,Done\n10/5/2026,9,1,0\n10/13/2026',8,2,0\n10/30/2026,5,3,2",
    );
    const mapping = suggestMapping(parsed.headers, workflow);
    const stateIds = workflow.map((s) => s.id);

    const result = applyCSVImport(parsed, mapping, [], stateIds);
    expect(result.snapshots.map((s) => s.date)).toEqual(['2026-10-05', '2026-10-30']);
    expect(result.snapshots[1].counts).toEqual({ backlog: 5, dev: 3, done: 2 });
    expect(result.skippedDates).toEqual(["10/13/2026'"]);
    expect(result.dateRange).toEqual({ first: '2026-10-05', last: '2026-10-30' });
  });

  it('reports the date range chronologically whatever the row order', () => {
    const parsed = parseCSV('Date,Backlog\n2024-03-01,1\n2024-01-01,2\n2024-02-01,3');
    const mapping = suggestMapping(parsed.headers, workflow);

    const result = applyCSVImport(parsed, mapping, [], workflow.map((s) => s.id));
    expect(result.dateRange).toEqual({ first: '2024-01-01', last: '2024-03-01' });
  });

  it('reports no date range when nothing imports', () => {
    const parsed = parseCSV('Date,Backlog\n20240101,5');
    const mapping = suggestMapping(parsed.headers, workflow);

    const result = applyCSVImport(parsed, mapping, [], workflow.map((s) => s.id));
    expect(result.importedCount).toBe(0);
    expect(result.dateRange).toBeNull();
  });

  it('handles no date column mapped', () => {
    const parsed = parseCSV('Backlog,Done\n5,3');
    const mapping = suggestMapping(parsed.headers, workflow);
    const stateIds = workflow.map((s) => s.id);

    const result = applyCSVImport(parsed, mapping, snapshots, stateIds);
    expect(result.importedCount).toBe(0);
    expect(result.snapshots).toEqual(snapshots);
  });

  it('round-trips through export/import without data loss', () => {
    const csv = snapshotsToCSV(snapshots, workflow, false);
    const parsed = parseCSV(csv);
    const mapping = suggestMapping(parsed.headers, workflow);
    const stateIds = workflow.map((s) => s.id);

    const result = applyCSVImport(parsed, mapping, [], stateIds);
    expect(result.snapshots).toHaveLength(snapshots.length);

    for (const original of snapshots) {
      const imported = result.snapshots.find((s) => s.date === original.date);
      expect(imported).toBeDefined();
      expect(imported!.counts).toEqual(original.counts);
    }
  });
});

describe('applyCSVImport — warnings', () => {
  const flow: WorkflowState[] = [
    { id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
    { id: 'dev', name: 'In Dev', color: '#3b82f6', category: 'active', order: 1 },
    { id: 'testing', name: 'Testing', color: '#f59e0b', category: 'active', order: 2 },
    { id: 'done', name: 'Done', color: '#22c55e', category: 'done', order: 3 },
  ];
  const flowIds = flow.map((s) => s.id);

  function importText(text: string, existing: Snapshot[] = [], mapping?: string[]) {
    const parsed = parseCSV(text);
    return applyCSVImport(parsed, mapping ?? suggestMapping(parsed.headers, flow), existing, flowIds);
  }

  const NONE = { changedCounts: [], unmappedStateIds: [], lostCounts: [] };

  describe('a cell that does not say the count stored for it', () => {
    it.each([
      ['', '', 0],
      ['abc', 'abc', 0],
      ['-3', '-3', 0],
      ['"1,234"', '1,234', 1],
      ['12abc', '12abc', 12],
      ['3.7', '3.7', 3],
      ['1e3', '1e3', 1],
    ])('%s is reported, as written, with the value stored', (cell, raw, value) => {
      const result = importText(`Date,Backlog,In Dev,Testing,Done\n2026-10-08,1,${cell},2,3`);
      expect(result).toMatchObject({
        ...NONE,
        changedCounts: [{ date: '2026-10-08', stateId: 'dev', raw, stored: value }],
      });
      expect(result.snapshots[0].counts.dev).toBe(value);
    });

    it.each(['5.0', '+4', '007', '12', '0'])('%s is not reported', (cell) => {
      expect(importText(`Date,Backlog,In Dev,Testing,Done\n2026-10-08,1,${cell},2,3`)).toMatchObject(NONE);
    });

    it('a cell of spaces only is a blank, and spaces around a number do not matter', () => {
      const parsed = { headers: ['Date', 'A', 'B', 'C', 'D'], rows: [['2026-10-08', '  ', ' 5 ', '1', '1']] };
      const result = applyCSVImport(parsed, ['date', ...flowIds], [], flowIds);
      expect(result.changedCounts).toEqual([{ date: '2026-10-08', stateId: 'backlog', raw: '  ', stored: 0 }]);
    });

    it('a cell a short row does not have is reported as a blank', () => {
      expect(importText('Date,Backlog,In Dev,Testing,Done\n2026-10-08,1,2,3').changedCounts).toEqual([
        { date: '2026-10-08', stateId: 'done', raw: '', stored: 0 },
      ]);
    });

    it('a cell in a skipped column is not reported', () => {
      expect(importText('Date,Backlog,In Dev,Testing,Done,Notes\n2026-10-08,1,2,3,4,abc')).toMatchObject(NONE);
    });
  });

  it('a file CFD exported itself gives no warning at all', () => {
    const existing: Snapshot[] = [
      { date: '2026-10-07', counts: { backlog: 12, dev: 3, testing: 0, done: 0 } },
      { date: '2026-10-08', counts: { backlog: 10, dev: 4 } },
      { date: '2026-10-09', counts: { backlog: 1234, dev: 0, testing: 7, done: 1000000 } },
    ];
    const named = flow.map((s) => (s.id === 'dev' ? { ...s, name: '=In "Dev", now' } : s));
    for (const newestFirst of [true, false]) {
      const parsed = parseCSV(snapshotsToCSV(existing, named, newestFirst));
      expect(
        applyCSVImport(parsed, suggestMapping(parsed.headers, named), existing, flowIds),
      ).toMatchObject({ ...NONE, importedCount: 3 });
    }
  });

  describe('a state the file leaves out', () => {
    it('on a new date is reported as left out, but not as a lost count', () => {
      const existing: Snapshot[] = [{ date: '2026-10-07', counts: { backlog: 1, dev: 1, testing: 6, done: 1 } }];
      expect(importText('Date,Backlog,In Dev,Done\n2026-10-08,1,2,3', existing)).toMatchObject({
        ...NONE,
        unmappedStateIds: ['testing'],
      });
    });

    it('on a date the project has is a lost count, with the count it has now', () => {
      const existing: Snapshot[] = [{ date: '2026-10-08', counts: { backlog: 1, dev: 1, testing: 6, done: 1 } }];
      expect(importText('Date,Backlog,In Dev,Done\n10/8/2026,1,2,3', existing)).toMatchObject({
        ...NONE,
        unmappedStateIds: ['testing'],
        lostCounts: [{ date: '2026-10-08', stateId: 'testing', current: 6 }],
      });
    });

    it('whose present count is 0, or not there, is not a lost count', () => {
      const existing: Snapshot[] = [
        { date: '2026-10-08', counts: { backlog: 1, dev: 1, testing: 0, done: 1 } },
        { date: '2026-10-09', counts: { backlog: 1, dev: 1, done: 1 } },
      ];
      const result = importText('Date,Backlog,In Dev,Done\n2026-10-08,1,2,3\n2026-10-09,1,2,3', existing);
      expect(result.unmappedStateIds).toEqual(['testing']);
      expect(result.lostCounts).toEqual([]);
    });

    it('is a lost count once for a date the file repeats', () => {
      const existing: Snapshot[] = [{ date: '2026-10-08', counts: { testing: 6 } }];
      const result = importText('Date,Backlog,In Dev,Done\n2026-10-08,1,2,3\n2026-10-08,4,5,6', existing);
      expect(result.lostCounts).toHaveLength(1);
    });
  });

  describe('only what will be stored is reported', () => {
    it('two rows with one date: only the last one\'s cells', () => {
      const header = 'Date,Backlog,In Dev,Testing,Done';
      expect(importText(`${header}\n2026-10-08,abc,,-3,1.5\n10/8/2026,1,2,3,4`)).toMatchObject(NONE);
      expect(importText(`${header}\n2026-10-08,1,2,3,4\n10/8/2026,1,x,3,4`).changedCounts).toEqual([
        { date: '2026-10-08', stateId: 'dev', raw: 'x', stored: 0 },
      ]);
    });

    it('two columns mapped to one state: only the last one\'s cell', () => {
      const mapping = ['date', 'backlog', 'dev', 'dev', 'testing', 'done'];
      const result = importText('Date,A,B,C,D,E\n2026-10-08,1,abc,2,3,4\n2026-10-09,1,2,xyz,3,4', [], mapping);
      expect(result).toMatchObject({
        ...NONE,
        changedCounts: [{ date: '2026-10-09', stateId: 'dev', raw: 'xyz', stored: 0 }],
      });
    });

    it('a row skipped for its date gives no warning', () => {
      const result = importText('Date,Backlog,In Dev,Testing,Done\nbaddate,abc,,,\n2026-10-08,1,2,3,4');
      expect(result).toMatchObject({ ...NONE, skippedCount: 1, importedCount: 1 });
    });

    it('nothing is reported when nothing can be imported', () => {
      const existing: Snapshot[] = [{ date: '2026-10-08', counts: { testing: 6 } }];
      expect(importText('Date,Backlog\nbaddate,abc', existing)).toMatchObject({ ...NONE, importedCount: 0 });
      expect(importText('Backlog\nabc', existing)).toMatchObject({ ...NONE, importedCount: 0 });
    });
  });

  it('every list runs in date order, then workflow order, whatever the file\'s order', () => {
    const existing: Snapshot[] = [
      { date: '2026-10-09', counts: { backlog: 1, dev: 0, testing: 4, done: 5 } },
      { date: '2026-10-08', counts: { backlog: 1, dev: 0, testing: 6, done: 7 } },
    ];
    const result = importText('In Dev,Date,Backlog\nb,2026-10-09,a\nd,2026-10-08,c', existing);
    expect(result.changedCounts.map((c) => [c.date, c.stateId, c.raw])).toEqual([
      ['2026-10-08', 'backlog', 'c'],
      ['2026-10-08', 'dev', 'd'],
      ['2026-10-09', 'backlog', 'a'],
      ['2026-10-09', 'dev', 'b'],
    ]);
    expect(result.unmappedStateIds).toEqual(['testing', 'done']);
    expect(result.lostCounts).toEqual([
      { date: '2026-10-08', stateId: 'testing', current: 6 },
      { date: '2026-10-08', stateId: 'done', current: 7 },
      { date: '2026-10-09', stateId: 'testing', current: 4 },
      { date: '2026-10-09', stateId: 'done', current: 5 },
    ]);
  });
});
