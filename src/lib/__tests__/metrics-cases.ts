// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** Projects that bring out everything the metrics panel can show (v0.28.0): for the panel, and for the assistant's copy. */
import { createSampleProject } from '@/lib/sample-data';
import type { MetricsPeriod, Project, Snapshot, WorkflowState } from '@/types';

const WORKFLOW: WorkflowState[] = [
  { id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
  { id: 'dev', name: 'In Dev', color: '#3b82f6', category: 'active', order: 1 },
  { id: 'done', name: 'Done', color: '#22c55e', category: 'done', order: 2 },
];

const day = (date: string, backlog: number, dev: number, done: number): Snapshot => ({ date, counts: { backlog, dev, done } });

function project(snapshots: Snapshot[], metricsPeriod: MetricsPeriod = { kind: 'all' }, workflow = WORKFLOW): Project {
  return { ...createSampleProject('Case'), id: 'case', workflow, snapshots, settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod } };
}

/** Ten days from backlog 1000, In Dev 200, Done 0: each rate is its growth ÷ 10. */
const tenDaysTo = (backlog: number, dev: number, done: number) => [day('2026-03-01', 1000, 200, 0), day('2026-03-11', backlog, dev, done)];
const cumulative = [day('2026-03-01', 9, 3, 0), day('2026-03-08', 8, 4, 7), day('2026-03-15', 9, 5, 14)];

export const METRICS_CASES: Record<string, Project> = {
  'the sample project': { ...createSampleProject(), id: 'sample' },
  'one row': project([day('2026-03-01', 4, 5, 3)]),
  'nothing completed': project([day('2026-03-01', 4, 5, 0), day('2026-03-05', 6, 7, 0)]),
  'Done going down': project([day('2026-02-01', 0, 2, 12), day('2026-02-02', 0, 2, 20), day('2026-02-03', 0, 2, 3)]),
  'work starting faster': project(tenDaysTo(910, 310, 400)),
  'work finishing faster': project(tenDaysTo(1010, 90, 500)),
  'requests arriving faster': project(tenDaysTo(1200, 200, 500)),
  'requests finishing faster': project(tenDaysTo(990, 100, 500)),
  'both faster': project(tenDaysTo(1000, 310, 400)),
  'a total that fell': project([day('2026-03-01', 20, 4, 0), day('2026-03-11', 5, 4, 10)]),
  'a custom period': project(cumulative, { kind: 'range', start: '2026-03-01', end: '2026-03-08' }),
  'a custom period over two years': project(cumulative, { kind: 'range', start: '2025-12-01', end: '2026-03-08' }),
  'a custom period with no row in it': project(cumulative, { kind: 'range', start: '2025-01-01', end: '2025-01-31' }),
  'one day': project(cumulative, { kind: 'days', value: 1 }),
  'days not offered': project(cumulative, { kind: 'days', value: 60 }),
  'a preset': project(cumulative, { kind: 'days', value: 7 }),
  'a period that cannot be read': project(cumulative, { kind: 'days' } as unknown as MetricsPeriod),
  'over two limits': project(cumulative, { kind: 'all' }, WORKFLOW.map((s) => (s.category === 'done' ? s : { ...s, wipLimit: 4 }))),
  'no rows': project([]),
};
