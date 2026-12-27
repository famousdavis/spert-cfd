// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { useMemo } from 'react';
import { useActiveProject } from '@/contexts/active-project-context';
import { normalizePeriod } from '@/lib/calculations';
import { PERIOD_OPTIONS, metricsDisplay, periodLabel, periodValue, type MetricWarning } from '@/lib/metrics-display';
import { MetricCard } from './metric-card';
import { AlertTriangle } from 'lucide-react';

/** What the panel says, and when, is `lib/metrics-display.ts`; this file only draws it (v0.28.0). */
function DoneDecreaseWarning({ heading, sentences }: MetricWarning) {
  return (
    <div className="mb-2 rounded border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 p-2">
      <div className="flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-200 mb-1">
        <AlertTriangle size={12} aria-hidden="true" />
        {heading}
      </div>
      <p className="text-xs text-amber-700 dark:text-amber-300">{sentences[0]}</p>
    </div>
  );
}

function FlowWarning({ heading, sentences }: MetricWarning) {
  return (
    <div className="mt-2 rounded border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 p-2">
      <div className="flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-200 mb-1">
        <AlertTriangle size={12} aria-hidden="true" />
        {heading}
      </div>
      <div className="space-y-1 text-xs text-amber-700 dark:text-amber-300">
        {sentences.map((sentence) => <p key={sentence}>{sentence}</p>)}
      </div>
    </div>
  );
}

export function MetricsPanel() {
  const { workflow, snapshots, settings, updateSettings } = useActiveProject();
  const period = normalizePeriod(settings.metricsPeriod);
  const selected = periodValue(period);
  const isPreset = PERIOD_OPTIONS.some((o) => o.value === selected);

  const metrics = useMemo(
    () => metricsDisplay(workflow, snapshots, settings.metricsPeriod),
    [workflow, snapshots, settings.metricsPeriod],
  );

  if (snapshots.length === 0) {
    return (
      <section className="mt-6">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-2">
          Metrics
        </h2>
        <p className="text-xs text-gray-400">Add data to see metrics</p>
      </section>
    );
  }

  return (
    <section className="mt-6">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
          Metrics
        </h2>
        <select
          id="metrics-period"
          name="metrics-period"
          value={selected}
          onChange={(e) => {
            const val = e.target.value;
            if (val === 'all') {
              updateSettings({ metricsPeriod: { kind: 'all' } });
            } else if (val.startsWith('days-')) {
              const days = parseInt(val.split('-')[1], 10);
              updateSettings({ metricsPeriod: { kind: 'days', value: days } });
            }
          }}
          className="rounded border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 px-1 py-0.5 text-xs"
          aria-label="Metrics period"
        >
          {PERIOD_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
          {!isPreset && (
            <option value={selected} disabled>
              {periodLabel(period)}
            </option>
          )}
        </select>
      </div>

      {metrics.doneWarning && <DoneDecreaseWarning {...metrics.doneWarning} />}

      <div className="grid grid-cols-2 gap-1.5">
        {metrics.values.map(({ label, shown, detail }) => (
          <MetricCard key={label} label={label} value={shown} sublabel={detail} />
        ))}
      </div>

      {metrics.flowWarning && <FlowWarning {...metrics.flowWarning} />}

      {/* WIP Violations */}
      {metrics.overLimit.length > 0 && (
        <div className="mt-2 rounded border border-amber-200 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/30 p-2">
          <div className="flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-200 mb-1">
            <AlertTriangle size={12} />
            WIP Violations
          </div>
          {metrics.overLimit.map((v) => (
            <div key={v.stateId} className="text-xs text-amber-700 dark:text-amber-300">
              {v.stateName}: {v.current}/{v.limit}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
