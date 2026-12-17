// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.26.1 (ACCT26, R2): what counts as work on a kept copy, and the record of
// what Keep Local Copy wrote. The rule that uses them is in
// keep-local-copy-again.test.ts.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Project } from '@/types';
import { isAsKept, recordKept, sameWork } from '../kept-copies';
import { LS_KEPT_COPIES } from '../constants';

const board = (): Project => ({
  id: 'c1',
  name: 'Board',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  workflow: [
    { id: 'bl', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
    { id: 'dn', name: 'Done', color: '#22c55e', category: 'done', order: 1 },
  ],
  snapshots: [
    { date: '2026-12-01', counts: { bl: 1, dn: 0 } },
    { date: '2026-12-02', counts: { bl: 2, dn: 1 } },
  ],
  settings: { gridSortNewestFirst: false, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
});

const WORK: Array<[string, (p: Project) => void]> = [
  ['the name', (p) => { p.name = 'Board 2'; }],
  ['a count', (p) => { p.snapshots[0].counts.bl = 5; }],
  ['a count cleared to 0', (p) => { p.snapshots[0].counts.bl = 0; }],
  ['a day added', (p) => { p.snapshots.push({ date: '2026-12-03', counts: {} }); }],
  ['a day deleted', (p) => { p.snapshots.pop(); }],
  ['a day\'s date', (p) => { p.snapshots[0].date = '2026-11-30'; }],
  ['a state\'s name', (p) => { p.workflow[0].name = 'To do'; }],
  ['a state\'s color', (p) => { p.workflow[0].color = '#000000'; }],
  ['a state\'s category', (p) => { p.workflow[0].category = 'active'; }],
  ['a WIP limit', (p) => { p.workflow[0].wipLimit = 3; }],
  ['the states\' order', (p) => { p.workflow[0].order = 1; p.workflow[1].order = 0; }],
  ['a state added', (p) => { p.workflow.push({ id: 'dv', name: 'Dev', color: '#3b82f6', category: 'active', order: 2 }); }],
];
const NOT_WORK: Array<[string, (p: Project) => void]> = [
  ['updatedAt, which a click into a cell moves', (p) => { p.updatedAt = '2026-12-09T00:00:00.000Z'; }],
  ['the sort, the period and the warnings', (p) => { p.settings = { gridSortNewestFirst: true, showWipWarnings: false, metricsPeriod: { kind: 'days', value: 30 } }; }],
  ['a missing count, stored as 0 when its cell is left', (p) => { delete p.snapshots[0].counts.dn; }],
  ['a WIP limit box left empty', (p) => { p.workflow[0].wipLimit = undefined; }],
  ['the order days are stored in', (p) => { p.snapshots.reverse(); }],
  ['the order states are stored in', (p) => { p.workflow.reverse(); }],
  ['the order of a day\'s keys', (p) => { p.snapshots[1].counts = { dn: 1, bl: 2 }; }],
  ['the account\'s people and history', (p) => { p.owner = 'u1'; p.members = { u1: 'owner' }; p._changeLog = []; p._version = '0.1.0'; }],
];
const changed = (edit: (p: Project) => void) => { const p = board(); edit(p); return p; };

beforeEach(() => localStorage.clear());

describe('the work in a project', () => {
  it.each(WORK)('is changed by %s', (_what, edit) => {
    recordKept(board());
    expect(sameWork(board(), changed(edit))).toBe(false);
    expect(isAsKept('c1', JSON.stringify(changed(edit)))).toBe(false);
  });

  it.each(NOT_WORK)('is not changed by %s', (_what, edit) => {
    recordKept(board());
    expect(sameWork(board(), changed(edit))).toBe(true);
    expect(isAsKept('c1', JSON.stringify(changed(edit)))).toBe(true);
  });
});

describe('the record', () => {
  it('holds one fingerprint per project, nothing of its content, and keeps the others', () => {
    recordKept(board());
    recordKept({ ...board(), id: 'c2', name: 'Other' });
    const kept = JSON.parse(localStorage.getItem(LS_KEPT_COPIES)!);
    expect(Object.keys(kept)).toEqual(['c1', 'c2']);
    expect(kept.c1).toMatch(/^[0-9a-z]+-[0-9a-z]+-[0-9a-z]+$/);
    expect(kept.c2).not.toBe(kept.c1);
  });

  it.each([
    ['absent', null],
    ['not JSON', '{'],
    ['null', 'null'],
    ['a list', '["x"]'],
    ['text', '"x"'],
    ['an entry that is not text', '{"c1":{"a":1}}'],
    ['an entry for another project only', '{"c2":"x"}'],
  ])('%s: no copy passes as untouched, and the next record repairs it', (_what, value) => {
    if (value !== null) localStorage.setItem(LS_KEPT_COPIES, value);
    expect(isAsKept('c1', JSON.stringify(board()))).toBe(false);
    recordKept(board());
    expect(isAsKept('c1', JSON.stringify(board()))).toBe(true);
  });

  it.each([['not JSON', '{'], ['null', 'null'], ['no days', '{"name":"Board"}']])('a stored text that is %s never passes as untouched', (_what, text) => {
    recordKept(board());
    expect(isAsKept('c1', text)).toBe(false);
  });

  it('a refused record is logged, never thrown: the copy itself is already written', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } });
    expect(() => recordKept(board())).not.toThrow();
    expect(log).toHaveBeenCalledWith(expect.any(String), 'QuotaExceededError');
    vi.unstubAllGlobals();
    log.mockRestore();
  });
});
