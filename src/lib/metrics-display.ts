// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What the metrics panel shows, as data (v0.28.0): the periods and their names, each card's words, and the warnings.
 * The panel draws it, and Connect AI's copy carries it, so an assistant reads the same words and figures as the person.
 */
import { calculateMetrics, type FlowLean, type FlowMetrics, type WipViolation } from '@/lib/calculations';
import { formatDate, formatDateShort } from '@/lib/dates';
import type { MetricsPeriod, Snapshot, WorkflowState } from '@/types';

export interface PeriodOption {
  value: string;
  label: string;
  period: MetricsPeriod;
}

const lastDays = (value: number): PeriodOption =>
  ({ value: `days-${value}`, label: `Last ${value} days`, period: { kind: 'days', value } });

/** The periods the panel offers. */
export const PERIOD_OPTIONS: readonly PeriodOption[] = [
  { value: 'all', label: 'All data', period: { kind: 'all' } },
  ...[7, 14, 30, 90].map(lastDays),
];

export function periodValue(period: MetricsPeriod): string {
  switch (period.kind) {
    case 'all':
      return 'all';
    case 'days':
      return `days-${period.value}`;
    case 'range':
      return 'range';
  }
}

/**
 * A name for a period no option offers (it arrived by import or from a cloud
 * document), so the select never says "All data" above metrics computed on
 * another window.
 */
export function periodLabel(period: MetricsPeriod): string {
  if (period.kind === 'days') {
    return `Last ${period.value} day${period.value === 1 ? '' : 's'}`;
  }
  if (period.kind === 'range') {
    const sameYear = period.start.slice(0, 4) === period.end.slice(0, 4);
    const start = sameYear ? formatDateShort(period.start) : formatDate(period.start);
    return `Custom: ${start} – ${formatDate(period.end)}`;
  }
  return 'All data';
}

/** One card: its label, its value, the small text under it, and the number behind the value (null where it shows "—"). */
export interface MetricValue {
  label: string;
  shown: string;
  detail: string;
  raw: number | null;
  unit: 'items' | 'items per day' | 'days';
}

export interface MetricWarning {
  heading: string;
  sentences: string[];
}

export interface MetricsDisplay {
  /** The six cards, in the panel's order. */
  values: MetricValue[];
  /** "Done count went down": above the cards. */
  doneWarning: MetricWarning | null;
  /** "Flow is not steady": below them. */
  flowWarning: MetricWarning | null;
  /** The states over their WIP limit in the period's last row. */
  overLimit: WipViolation[];
  spanDays: number;
}

const CYCLE_TIME_LEAN: Record<FlowLean, string> = {
  'in-faster': 'Work is starting faster than it finishes. If this continues, Cycle Time will understate how long new work takes.',
  'out-faster': 'Work is finishing faster than it starts. If this continues, Cycle Time will overstate how long new work takes.',
};

const LEAD_TIME_LEAN: Record<FlowLean, string> = {
  'in-faster': 'Requests are arriving faster than they finish. If this continues, Lead Time will understate how long new requests take.',
  'out-faster': 'Requests are finishing faster than new ones arrive. If this continues, Lead Time will overstate how long new requests take.',
};

const TOTAL_FELL =
  'Items were removed without being done (the total across all states went down), so Arrival Rate shows 0.';

function doneWarning({ doneDecrease }: FlowMetrics): MetricWarning | null {
  if (!doneDecrease) return null;
  const { from, to } = doneDecrease;
  return {
    heading: 'Done count went down',
    sentences: [
      `Between ${formatDate(from)} and ${formatDate(to)}. A CFD needs cumulative Done counts (every item finished so ` +
      'far), so the rates and times below may be wrong.',
    ],
  };
}

/**
 * Cycle Time and Lead Time assume work starts and arrives about as fast as it
 * finishes. A fall in the total is said whatever the volume: it is why
 * Arrival Rate reads 0. A falling Done already says the rates and times may be
 * wrong, so this is not said beside it.
 */
function flowWarning({ doneDecrease, cycleTimeLean, leadTimeLean, totalFell }: FlowMetrics): MetricWarning | null {
  if (doneDecrease) return null;
  const sentences = [
    cycleTimeLean && CYCLE_TIME_LEAN[cycleTimeLean],
    leadTimeLean && LEAD_TIME_LEAN[leadTimeLean],
    totalFell && TOTAL_FELL,
  ].filter((s): s is string => !!s);
  return sentences.length > 0 ? { heading: 'Flow is not steady', sentences } : null;
}

const rate = (label: string, perDay: number, detail: string): MetricValue =>
  ({ label, shown: `${perDay.toFixed(1)}/d`, detail, raw: perDay, unit: 'items per day' });
const time = (label: string, days: number, detail: string): MetricValue =>
  ({ label, shown: days > 0 ? `${days.toFixed(1)}d` : '—', detail, raw: days > 0 ? days : null, unit: 'days' });

/**
 * Left column: work started → done; right column: request → done. WIP is the
 * period's average, the figure Cycle Time divides, with today's count beneath;
 * with no span there is nothing to average.
 */
function cards(m: FlowMetrics): MetricValue[] {
  const hasSpan = m.spanDays > 0;
  return [
    {
      label: 'WIP',
      shown: hasSpan ? m.avgWip.toFixed(1) : String(m.totalWip),
      detail: hasSpan ? `avg · ${m.totalWip} now` : 'active items now',
      raw: hasSpan ? m.avgWip : m.totalWip,
      unit: 'items',
    },
    rate('Throughput', m.throughput, 'items completed'),
    rate('Start Rate', m.startRate, 'items started'),
    rate('Arrival Rate', m.arrivalRate, 'new requests'),
    time('Cycle Time', m.avgCycleTime, "Little's Law"),
    time('Lead Time', m.avgLeadTime, hasSpan ? `Little's Law\navg ${m.avgLeadWip.toFixed(1)} items` : "Little's Law"),
  ];
}

export function metricsDisplay(workflow: WorkflowState[], snapshots: Snapshot[], period: MetricsPeriod): MetricsDisplay {
  const m = calculateMetrics(workflow, snapshots, period);
  return {
    values: cards(m),
    doneWarning: doneWarning(m),
    flowWarning: flowWarning(m),
    overLimit: m.wipViolations,
    spanDays: m.spanDays,
  };
}
