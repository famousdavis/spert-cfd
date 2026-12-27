// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// What the metrics panel draws, to the character (v0.28.0). The snapshots were written by v0.27.2's panel, before its
// display rule moved to `lib/metrics-display.ts`, so that an assistant reads the same words. They change only when the
// panel is meant to: v0.28.1 put "If this continues" into the four steady-flow warnings, and nothing else moved.
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { METRICS_CASES } from '@/lib/__tests__/metrics-cases';
import type { Project } from '@/types';

const mock = vi.hoisted(() => ({ project: null as unknown }));
vi.mock('@/contexts/active-project-context', () => ({
  useActiveProject: () => ({ ...(mock.project as Project), updateSettings: () => {} }),
}));
import { MetricsPanel } from '../metrics/metrics-panel';

afterEach(cleanup);

it.each(Object.entries(METRICS_CASES))('draws %s as v0.27.2 did', (_name, project) => {
  mock.project = project;
  expect(render(<MetricsPanel />).container.innerHTML).toMatchSnapshot();
});
