// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The copy of a project that a connected assistant reads (v0.28.0). The relay's reader checks every value of it and
 * refuses the whole copy for one it does not accept, while the app's import and account checks let more through. So
 * each such case is decided here.
 *
 * ⚠️ Every field is named. Never spread or clone the project or an object in it: whoever holds the session's id can
 * read the copy, and a project also carries its owner, its members and its history.
 */
import { nanoid } from 'nanoid';
import { filterSnapshotsByPeriod, normalizePeriod } from '@/lib/calculations';
import { UNNAMED_PROJECT } from '@/lib/cloud-load-guards';
import { APP_VERSION } from '@/lib/constants';
import { sortSnapshots, sortWorkflow } from '@/lib/dates';
import { stripUndefined } from '@/lib/firestore-helpers';
import { PERIOD_OPTIONS, metricsDisplay, periodLabel, periodValue, type MetricWarning } from '@/lib/metrics-display';
import type { MetricsPeriod, Project, Snapshot, StateCategory, WorkflowState } from '@/types';
import { COPY_LIMIT_BYTES, documentSize, valueSize } from './copy-size';

export const MAX_STATES = 100;
export const MAX_ROWS = 5_000;
const MAX_NAME = 200;

export interface Paired {
  /** The session's `openProductId`: a random id, never the project's own. */
  id: string;
  name: string;
}

interface CopyMetrics {
  period: MetricsPeriod;
  label: string;
  currentInApp: boolean;
  effective: { firstDate: string | null; lastDate: string | null; snapshots: number; spanDays: number };
  values: Array<{ label: string; shown: string; detail: string; raw: number | null; unit: string }>;
  overLimit: Array<{ state: string; current: number; limit: number }>;
  warnings: string[];
}

export interface CopyContent {
  workflow: Array<{ id: string; name: string; category: StateCategory; wipLimit?: number; order: number }>;
  snapshots: Snapshot[];
  metrics: CopyMetrics[];
  truncatedBefore: string | null;
  degraded: null;
}

export interface AiCopy extends Partial<CopyContent> {
  schema: 'spert-cfd-ai-snapshot/1';
  revision: string;
  capturedAt: string;
  appVersion: string;
  paired: Paired & { open: boolean };
}

// ── Texts, dates and numbers the reader accepts ─────────────────────────────

/** At most `max` UTF-16 units, ending in "…" when cut, with no half of a character left. */
export function cut(text: string, max: number): string {
  const kept = text.length <= max ? text : `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
  return kept.replace(/\p{Surrogate}/gu, '\uFFFD');
}

/** A `YYYY-MM-DD` that exists. `isValidDate` accepts looser forms. */
export function isRealDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

const realOrNull = (date: string | undefined): string | null => (date !== undefined && isRealDate(date) ? date : null);
const finiteOrNull = (n: number | null): number | null => (Number.isFinite(n) ? n : null);

export const shownName = (name: string): string => cut(name || UNNAMED_PROJECT, MAX_NAME);

// ── Rows ────────────────────────────────────────────────────────────────────

/** The row with its counts under the copy's own ids, or null when a count is not a whole number of 0 or more. */
function rowOf({ date, counts }: Snapshot, states: readonly WorkflowState[]): Snapshot | null {
  const sent: Record<string, number> = {};
  for (const [i, { id }] of states.entries()) {
    // An own property: a state's id may be "constructor". No count is 0, as the grid shows.
    const count = (Object.hasOwn(counts, id) ? counts[id] : 0) ?? 0;
    if (!Number.isSafeInteger(count) || count < 0) return null;
    sent[`s${i + 1}`] = count || 0; // never -0
  }
  return { date, counts: sent };
}

/** The rows the format can hold, oldest first. Of rows with the same date, only the last can go. */
function rowsOf(snapshots: readonly Snapshot[], states: readonly WorkflowState[]): Snapshot[] {
  const last = new Map(snapshots.map((s, i) => [s.date, i]));
  const rows = snapshots
    .filter((s, i) => isRealDate(s.date) && last.get(s.date) === i)
    .map((s) => rowOf(s, states))
    .filter((row) => row !== null);
  return sortSnapshots(rows);
}

// ── What only the assistant is told ─────────────────────────────────────────

const rowsLeftOutText = (n: number): string => (n === 1
  ? '1 daily row is not in this copy, because its date does not exist or is repeated, or a count is not a whole number of 0 or more. The metrics still include it.'
  : `${n} daily rows are not in this copy, because their date does not exist or is repeated, or a count is not a whole number of 0 or more. The metrics still include them.`);
const statesLeftOutText = (n: number): string =>
  `Only the first 100 of this project's ${n} workflow states are in this copy. The metrics still include them all.`;

// ── Metrics ─────────────────────────────────────────────────────────────────

const warningText = ({ heading, sentences }: MetricWarning): string => cut(`${heading}. ${sentences.join(' ')}`, 500);

/** The period as the format can hold it, or null: a custom one of loose dates that no row gives real ones. */
function periodOf(period: MetricsPeriod, used: readonly Snapshot[]): MetricsPeriod | null {
  if (period.kind === 'all') return { kind: 'all' };
  if (period.kind === 'days') return { kind: 'days', value: period.value };
  if (isRealDate(period.start) && isRealDate(period.end)) return { kind: 'range', start: period.start, end: period.end };
  const dates = used.map((s) => s.date).filter(isRealDate);
  return dates.length > 0 ? { kind: 'range', start: dates[0], end: dates[dates.length - 1] } : null;
}

function metricsOf({ workflow, snapshots }: Project, period: MetricsPeriod, currentInApp: boolean, notes: string[]): CopyMetrics | null {
  const used = sortSnapshots(filterSnapshotsByPeriod(snapshots, period));
  const sent = periodOf(period, used);
  if (!sent) return null;
  const shown = metricsDisplay(workflow, snapshots, period);
  const { spanDays } = shown;
  return {
    period: sent,
    label: cut(periodLabel(period), 200),
    currentInApp,
    effective: {
      firstDate: realOrNull(used[0]?.date),
      lastDate: realOrNull(used[used.length - 1]?.date),
      snapshots: used.length,
      spanDays: Number.isSafeInteger(spanDays) && spanDays > 0 ? spanDays : 0,
    },
    values: shown.values.map((v) => ({
      label: v.label, shown: cut(v.shown, 100), detail: cut(v.detail, 500), raw: finiteOrNull(v.raw), unit: v.unit,
    })),
    overLimit: shown.overLimit
      .filter((v) => Number.isFinite(v.current) && Number.isFinite(v.limit))
      .slice(0, MAX_STATES)
      .map((v) => ({ state: cut(v.stateName, MAX_NAME), current: v.current, limit: v.limit })),
    warnings: [shown.doneWarning, shown.flowWarning].filter((w) => w !== null).map(warningText).concat(notes),
  };
}

/** The panel's present period first, then its other presets. "All data" is always one of them. */
function allMetrics(project: Project, notes: string[]): CopyMetrics[] {
  if (project.snapshots.length === 0) return []; // the panel shows none either
  const present = normalizePeriod(project.settings.metricsPeriod);
  const others = PERIOD_OPTIONS.map((o) => o.period).filter((p) => periodValue(p) !== periodValue(present));
  return [present, ...others]
    .map((period, i) => metricsOf(project, period, i === 0, notes))
    .filter((m) => m !== null);
}

// ── The copy ────────────────────────────────────────────────────────────────

function contentOf(project: Project): CopyContent {
  const all = sortWorkflow(project.workflow);
  const states = all.slice(0, MAX_STATES);
  const rows = rowsOf(project.snapshots, states);
  const leftOut = project.snapshots.length - rows.length;
  const notes = [
    ...(leftOut > 0 ? [rowsLeftOutText(leftOut)] : []),
    ...(all.length > MAX_STATES ? [statesLeftOutText(all.length)] : []),
  ];
  return {
    workflow: states.map((s, i) => ({
      id: `s${i + 1}`,
      name: cut(s.name, MAX_NAME),
      category: s.category,
      wipLimit: s.wipLimit !== undefined && Number.isFinite(s.wipLimit) && s.wipLimit > 0 ? s.wipLimit : undefined,
      order: i,
    })),
    snapshots: rows,
    metrics: allMetrics(project, notes), // from the whole project, before a row is left out for size
    truncatedBefore: null,
    degraded: null,
  };
}

/** Leaves out the oldest rows until the copy fits, by number and by size. */
function fit(copy: AiCopy & CopyContent, sessionId: string): void {
  const rows = copy.snapshots;
  if (rows.length <= MAX_ROWS && documentSize(copy, sessionId) <= COPY_LIMIT_BYTES) return;
  let room = COPY_LIMIT_BYTES - documentSize({ ...copy, snapshots: [], truncatedBefore: rows[0].date }, sessionId);
  let from = rows.length;
  while (rows.length - from < MAX_ROWS && valueSize(rows[from - 1]) <= room) {
    from--;
    room -= valueSize(rows[from]);
  }
  copy.snapshots = rows.slice(from);
  copy.truncatedBefore = rows[from].date; // there is always one: a copy with no rows is far under the limit
}

/** The copy of `project`, or, for null, of a paired project that is not open. */
export function buildCopy(project: Project | null, paired: Paired, sessionId: string): AiCopy {
  const closed: AiCopy = {
    schema: 'spert-cfd-ai-snapshot/1',
    revision: nanoid(12),
    capturedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    paired: { id: paired.id, name: shownName(paired.name), open: project !== null },
  };
  if (!project) return closed;
  const copy = stripUndefined({ ...closed, ...contentOf(project) });
  fit(copy, sessionId);
  return copy;
}

/** Equal for two copies that say the same, whenever they were made. */
export const contentKey = (copy: AiCopy): string => JSON.stringify({ ...copy, revision: '', capturedAt: '' });
