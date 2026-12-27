// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { describe, expect, it } from 'vitest';
import { METRICS_CASES } from '@/lib/__tests__/metrics-cases';
import { APP_VERSION } from '@/lib/constants';
import { metricsDisplay } from '@/lib/metrics-display';
import { createSampleProject } from '@/lib/sample-data';
import type { Project, Snapshot, WorkflowState } from '@/types';
import { buildCopy as build, contentKey, cut, type AiCopy, type CopyContent } from '../copy';
import { COPY_LIMIT_BYTES, documentSize, valueSize } from '../copy-size';
import example from './cfd-snapshot-example.json';
import { readerFaults } from './reader-checks';

const SESSION = '123e4567-e89b-42d3-a456-426614174000';
const PAIRED = { id: 'random-id', name: 'Checkout' };

/** Every copy built here is held to what the relay's reader accepts. */
function buildCopy(project: Project): AiCopy & CopyContent {
  const copy = build(project, PAIRED, SESSION);
  expect(readerFaults(copy)).toEqual([]);
  return copy as AiCopy & CopyContent;
}

const state = (id: string, over: Partial<WorkflowState> = {}): WorkflowState =>
  ({ id, name: id || 'State', color: '#3b82f6', category: 'active', order: 0, ...over });
const project = (workflow: WorkflowState[], snapshots: Snapshot[], over: Partial<Project> = {}): Project => ({
  id: 'the-real-id', name: 'Checkout', createdAt: '2026-01-01T00:00:00.000Z', workflow, snapshots,
  settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } }, ...over,
});
const dayText = (n: number): string => new Date(Date.UTC(2010, 0, 1 + n)).toISOString().slice(0, 10);
const days = (n: number, counts: (i: number) => Record<string, number> = (i) => ({ a: i })): Snapshot[] =>
  Array.from({ length: n }, (_, i) => ({ date: dayText(i), counts: counts(i) }));
const dates = (copy: CopyContent) => copy.snapshots.map((s) => s.date);

describe('the format', () => {
  it('the relay\'s own example passes the checks, and a broken one does not', () => {
    expect(readerFaults(example)).toEqual([]);
    expect(readerFaults({ ...example, revision: 'two words' })).toEqual(['copy.revision']);
    expect(readerFaults({ ...example, snapshots: [...example.snapshots, example.snapshots[0]] })).toEqual(['copy.snapshots: a date twice']);
    expect(readerFaults({ ...example, owner: 'someone' })).toEqual(['copy.owner is not known']);
  });

  it('the sample project says what the example says, but for the ids', () => {
    const copy = buildCopy({ ...createSampleProject('Sample: 2-Week Sprint'), id: 'x' });
    const ids = example.workflow.map((s) => s.id);
    expect(copy.workflow).toEqual(example.workflow.map((s, i) => ({ ...s, id: `s${i + 1}` })));
    expect(copy.snapshots).toEqual(example.snapshots.map((row) => ({
      date: row.date, counts: Object.fromEntries(ids.map((id, i) => [`s${i + 1}`, row.counts[id as 'dev']])),
    })));
    expect(copy.metrics).toEqual(example.metrics);
    expect([copy.truncatedBefore, copy.degraded, copy.appVersion]).toEqual([null, null, APP_VERSION]);
  });

  it('a project that is not open is only named', () => {
    const copy = build(null, PAIRED, SESSION);
    expect(readerFaults(copy)).toEqual([]);
    expect(Object.keys(copy).sort()).toEqual(['appVersion', 'capturedAt', 'paired', 'revision', 'schema']);
    expect(copy.paired).toEqual({ ...PAIRED, open: false });
  });

  it('nothing of a project but what the format names is in it', () => {
    const marked = {
      ...createSampleProject('Marked'), id: 'MARK-id', owner: 'MARK-owner', members: { 'MARK-member': 'owner' }, createdAt: 'MARK-created',
      updatedAt: 'MARK-updated', schemaVersion: 'MARK-schema', _originRef: 'MARK-origin', _storageRef: 'MARK-storage',
      _changeLog: [{ action: 'created', timestamp: 'MARK-time', actor: 'MARK-actor' }], unknown: { deep: 'MARK-unknown' },
    } as unknown as Project;
    const extra = { note: 'MARK-extra' };
    marked.workflow = marked.workflow.map((s) => ({ ...s, ...extra, id: `MARK-${s.id}` }));
    marked.snapshots = marked.snapshots.map((s) => ({
      ...s, ...extra, counts: { ...Object.fromEntries(Object.entries(s.counts).map(([k, n]) => [`MARK-${k}`, n])), 'MARK-gone': 7 },
    }));
    marked.settings = { ...marked.settings, ...extra };
    const sent = JSON.stringify(buildCopy(marked));
    expect(JSON.stringify(marked)).toContain('MARK-extra');
    expect(sent).not.toContain('MARK');
    expect(sent).toContain('In Dev'); // the control
  });

  it('has equal keys while it says the same, and another when it does not', () => {
    const p = createSampleProject();
    const [a, b] = [buildCopy(p), buildCopy(p)];
    expect(a.revision).not.toBe(b.revision);
    expect(a.revision).toMatch(/^[\w-]{12}$/);
    expect(contentKey(a)).toBe(contentKey(b));
    expect(contentKey(buildCopy({ ...p, snapshots: p.snapshots.slice(1) }))).not.toBe(contentKey(a));
    expect(contentKey(build(null, PAIRED, SESSION))).not.toBe(contentKey(a));
  });
});

describe('what the format cannot hold', () => {
  it('state ids of any kind become s1, s2, … in the order the app shows', () => {
    const counts = JSON.parse('{"": 1, "__proto__": 2, "twice": 3, "gone": 9}') as Record<string, number>;
    const long = 'x'.repeat(5_000);
    const workflow = [
      state(long, { order: 5, name: 'Long' }), state('twice', { order: 3, name: 'Second' }), state('__proto__', { order: 1 }),
      state('', { order: 0, name: 'Empty' }), state('twice', { order: 2, name: 'First' }), state('constructor', { order: 4 }),
    ];
    const copy = buildCopy(project(workflow, [{ date: '2026-03-01', counts: { ...counts, [long]: 4 } }]));
    expect(copy.workflow.map((s) => [s.id, s.name, s.order])).toEqual([
      ['s1', 'Empty', 0], ['s2', '__proto__', 1], ['s3', 'First', 2], ['s4', 'Second', 3], ['s5', 'constructor', 4], ['s6', 'Long', 5],
    ]);
    // `constructor` has no count here, and must not find the object's own function; `gone` is no state now.
    expect(copy.snapshots[0].counts).toMatchObject({ s1: 1, s3: 3, s4: 3, s5: 0, s6: 4 });
    expect(Object.keys(copy.snapshots[0].counts)).toHaveLength(6);
  });

  it('a stored "__proto__" count is read', () => {
    const counts = JSON.parse('{"__proto__": 2}') as Record<string, number>;
    expect(buildCopy(project([state('__proto__')], [{ date: '2026-03-01', counts }])).snapshots[0].counts).toEqual({ s1: 2 });
  });

  it.each([
    ['a date that does not exist', { date: '2026-02-30', counts: { a: 1 } }],
    ['a date in another form', { date: '20260301', counts: { a: 1 } }],
    ['a count below 0', { date: '2026-03-05', counts: { a: -1 } }],
    ['a count that is not whole', { date: '2026-03-05', counts: { a: 1.5 } }],
    ['a count above 2^53 − 1', { date: '2026-03-05', counts: { a: 2 ** 53 } }],
  ])('a row with %s is left out, and every period says so', (_what, row) => {
    const copy = buildCopy(project([state('a')], [...days(3), row]));
    expect(dates(copy)).toEqual([dayText(0), dayText(1), dayText(2)]);
    expect(copy.metrics).toHaveLength(5);
    for (const m of copy.metrics) {
      expect(m.warnings.at(-1)).toBe('1 daily row is not in this copy, because its date does not exist or is repeated, or a count is not a whole number of 0 or more. The metrics still include it.');
    }
    expect(copy.metrics[0].effective.snapshots).toBe(4); // the whole project's
  });

  it('of rows with one date the last goes, and the number left out is said', () => {
    const rows = [{ date: '2026-03-01', counts: { a: 1 } }, { date: '2026-03-01', counts: { a: 2 } }, { date: '2026-03-01', counts: { a: 3 } }];
    const copy = buildCopy(project([state('a')], rows));
    expect(copy.snapshots).toEqual([{ date: '2026-03-01', counts: { s1: 3 } }]);
    expect(copy.metrics[0].warnings).toContain('2 daily rows are not in this copy, because their date does not exist or is repeated, or a count is not a whole number of 0 or more. The metrics still include them.');
  });

  it('a count for a state that no longer exists never costs its row', () => {
    const copy = buildCopy(project([state('a')], [{ date: '2026-03-01', counts: { a: 1, gone: -5 } }]));
    expect(copy.snapshots).toEqual([{ date: '2026-03-01', counts: { s1: 1 } }]);
    expect(copy.metrics[0].warnings).toEqual([]);
  });

  it('only the first 100 states go, and every period says so', () => {
    const workflow = Array.from({ length: 101 }, (_, i) => state(`id${i}`, { name: `State ${i}`, order: i, wipLimit: 1 }));
    const copy = buildCopy(project(workflow, [{ date: '2026-03-01', counts: Object.fromEntries(workflow.map((s) => [s.id, 2])) }]));
    expect(copy.workflow).toHaveLength(100);
    expect(Object.keys(copy.snapshots[0].counts)).toHaveLength(100);
    for (const m of copy.metrics) {
      expect(m.overLimit).toHaveLength(100);
      expect(m.warnings).toEqual(["Only the first 100 of this project's 101 workflow states are in this copy. The metrics still include them all."]);
      expect(m.values[0].shown).toBe('202'); // all 101
    }
  });

  it('names are cut to 200, ending in "…", and half a character never goes', () => {
    expect(cut('a'.repeat(200), 200)).toBe('a'.repeat(200));
    expect(cut('a'.repeat(201), 200)).toBe(`${'a'.repeat(199)}…`);
    expect(cut(`${'a'.repeat(198)}😀b`, 200)).toBe(`${'a'.repeat(198)}…`);
    expect(cut('a\uD800b\uDC00😀', 200)).toBe('a\uFFFDb\uFFFD😀');
    const long = 'n'.repeat(500);
    const copy = buildCopy(project([state('a', { name: long, wipLimit: 1 })], days(3)));
    expect(copy.workflow[0].name).toBe(`${'n'.repeat(199)}…`);
    expect(copy.metrics[0].overLimit[0].state).toBe(`${'n'.repeat(199)}…`);
    expect(build(null, { id: 'x', name: long }, SESSION).paired.name).toBe(`${'n'.repeat(199)}…`);
    expect(build(null, { id: 'x', name: '' }, SESSION).paired.name).toBe('Untitled project');
  });

  it.each([undefined, 0, -3, Infinity, NaN])('a WIP limit of %s is not sent', (wipLimit) => {
    expect(buildCopy(project([state('a', { wipLimit })], days(2))).workflow[0]).not.toHaveProperty('wipLimit');
  });

  it('a custom period of loose dates takes the dates of its rows, or is left out', () => {
    const loose = (start: string, end: string) => buildCopy(project([state('a')], days(5), {
      settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'range', start, end } },
    })).metrics;
    const [used] = loose('2010-01-02T00:00', '2010-01-04T00:00');
    expect(used).toMatchObject({ currentInApp: true, period: { kind: 'range', start: '2010-01-03', end: '2010-01-04' } });
    expect(used.label).toBe('Custom: Jan 2 – Jan 4, 2010');
    expect(loose('2009', '2009-12').map((m) => m.currentInApp)).toEqual([false, false, false, false, false]);
  });

  it('an impossible date leaves no date, number or span that cannot be read', () => {
    const copy = buildCopy(project([state('a')], [{ date: '2026-02-30', counts: { a: 1 } }, { date: '2026-02-31', counts: { a: 4 } }]));
    expect(copy.snapshots).toEqual([]);
    expect(copy.metrics[0].effective).toEqual({ firstDate: null, lastDate: null, snapshots: 2, spanDays: 0 });
  });
});

describe('the metrics are the panel\'s', () => {
  it.each(Object.entries(METRICS_CASES))('for %s', (name, p) => {
    const copy = buildCopy(p);
    if (name === 'no rows') {
      expect(copy.metrics).toEqual([]);
      return;
    }
    expect(copy.metrics.map((m) => m.currentInApp)).toEqual(copy.metrics.map((_, i) => i === 0));
    expect(copy.metrics.filter((m) => m.period.kind === 'all')).toHaveLength(1);
    expect(new Set(copy.metrics.map((m) => m.label)).size).toBe(copy.metrics.length);
    for (const m of copy.metrics) {
      const panel = metricsDisplay(p.workflow, p.snapshots, m.period);
      expect(m.values).toEqual(panel.values);
      expect(m.values.every((v) => (v.raw === null) === (v.shown === '—'))).toBe(true);
      expect(m.overLimit).toEqual(panel.overLimit.map((v) => ({ state: v.stateName, current: v.current, limit: v.limit })));
      const [warning] = [panel.doneWarning, panel.flowWarning].filter((w) => w !== null);
      expect(m.warnings).toEqual(warning ? [`${warning.heading}. ${warning.sentences.join(' ')}`] : []);
    }
  });
});

describe('the size', () => {
  it('follows Firestore\'s formula', () => {
    expect(valueSize({ a: 'é', b: 1, c: null, d: [true, 'x'] })).toBe(2 + 3 + 2 + 8 + 2 + 1 + 2 + 1 + 2);
    // anonymous_sessions 19, the id 37, snapshot 9, current 8 and 16; two times; `project`; 32.
    expect(documentSize({}, SESSION)).toBe(89 + (10 + 8) + (10 + 8) + 8 + 32);
  });

  it.each([[4_999, null, 4_999], [5_000, null, 5_000], [5_001, dayText(1), 5_000]])('%i rows', (n, truncatedBefore, sent) => {
    const copy = buildCopy(project([state('a')], days(n)));
    expect(copy.truncatedBefore).toBe(truncatedBefore);
    expect(copy.snapshots).toHaveLength(sent);
    expect(copy.snapshots.at(-1)!.date).toBe(dayText(n - 1));
    const all = copy.metrics.find((m) => m.period.kind === 'all')!;
    expect(all.effective).toMatchObject({ firstDate: dayText(0), snapshots: n });
  });

  it('just under the limit nothing is left out, and just over it the oldest row is', () => {
    const workflow = Array.from({ length: 30 }, (_, i) => state(`id${i}`, { order: i, name: 'n' }));
    const make = (rows: number, pad: number) =>
      project(workflow.map((s, i) => ({ ...s, name: 'n'.repeat(1 + Math.min(199, Math.max(0, pad - i * 199))) })), days(rows, () => ({})));
    const sizeOf = (copy: AiCopy) => documentSize(copy, SESSION);
    // As many rows as fit, then names made longer until the copy is exactly at the limit.
    const some = buildCopy(make(100, 0)); // enough for every text of the metrics to have its final length
    const rows = 100 + Math.floor((COPY_LIMIT_BYTES - sizeOf(some)) / valueSize(some.snapshots[0]));
    const room = COPY_LIMIT_BYTES - sizeOf(buildCopy(make(rows, 0)));
    expect(room).toBeGreaterThanOrEqual(0);
    const full = buildCopy(make(rows, room));
    expect([sizeOf(full), full.truncatedBefore]).toEqual([COPY_LIMIT_BYTES, null]);
    const over = buildCopy(make(rows, room + 1));
    expect(over.truncatedBefore).toBe(dayText(1));
    expect(over.snapshots).toHaveLength(rows - 1);
    expect(sizeOf(over)).toBeLessThanOrEqual(COPY_LIMIT_BYTES);
  });

  it('the largest copy with no rows is under the limit, so leaving out rows is always enough', () => {
    const name = '漢'.repeat(200);
    const workflow = Array.from({ length: 101 }, (_, i) => state(`id${i}`, { name, order: i, wipLimit: 0.5 }));
    const rows = days(3, (i) => Object.fromEntries(workflow.map((s) => [s.id, 2 ** 40 + i])));
    const p = project(workflow, [...rows, { date: '2026-02-30', counts: {} }].reverse(), { name });
    p.settings.metricsPeriod = { kind: 'days', value: 6_000 };
    const copy = build(p, { id: 'x'.repeat(36), name }, SESSION) as AiCopy & CopyContent;
    expect(readerFaults(copy)).toEqual([]);
    expect(copy.metrics).toHaveLength(6);
    const size = documentSize({ ...copy, snapshots: [] }, SESSION);
    // Every text of the metrics at the format's own limit as well, though the panel writes none so long.
    const texts = copy.metrics.length * (200 + 6 * (200 + 100 + 500 + 100) + 4 * 500) * 3;
    expect(size + texts).toBeLessThan(COPY_LIMIT_BYTES);
  });
});
