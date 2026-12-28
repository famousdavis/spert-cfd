// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// The bands stay in workflow order, Done at the bottom and Backlog on top,
// whatever is hidden, shown or edited. recharts 3 stacks areas in the order they
// MOUNT, not the order they are rendered, so an area that unmounts and comes back
// goes to the top of the stack. The DOM order stays right while that happens:
// these tests read where each band is DRAWN, never the order of the elements.

import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Snapshot, WorkflowState } from '@/types';

const STATES: WorkflowState[] = [
  { id: 'backlog', name: 'Backlog', color: '#000001', category: 'backlog', order: 0 },
  { id: 'dev', name: 'Dev', color: '#000002', category: 'active', order: 1 },
  { id: 'review', name: 'Review', color: '#000003', category: 'active', order: 2 },
  { id: 'done', name: 'Done', color: '#000004', category: 'done', order: 3 },
];
const SNAPSHOTS: Snapshot[] = [
  { date: '2026-06-01', counts: { backlog: 40, dev: 4, review: 3, done: 5, test: 6 } },
  { date: '2026-06-02', counts: { backlog: 30, dev: 6, review: 5, done: 11, test: 7 } },
  { date: '2026-06-03', counts: { backlog: 20, dev: 5, review: 7, done: 20, test: 8 } },
];

// A store, not a plain object: `CFDChart` is a memo with no props, so an edit to
// the workflow reaches it only through its context.
const h = vi.hoisted(() => ({
  value: { workflow: [] as WorkflowState[], snapshots: [] as Snapshot[] },
  listeners: new Set<() => void>(),
}));
vi.mock('@/contexts/active-project-context', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (listener: () => void) => {
    h.listeners.add(listener);
    return () => h.listeners.delete(listener);
  };
  return { useActiveProject: () => useSyncExternalStore(subscribe, () => h.value) };
});

import { CFDChart } from '../chart/cfd-chart';

const realResizeObserver = globalThis.ResizeObserver;
beforeAll(() => {
  // jsdom has no layout, and recharts draws nothing in a box of no size.
  globalThis.ResizeObserver = class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe() {
      const entry = { contentRect: { width: 800, height: 300 } } as ResizeObserverEntry;
      this.callback([entry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterAll(() => {
  globalThis.ResizeObserver = realResizeObserver;
});
beforeEach(() => {
  h.value = { workflow: STATES, snapshots: SNAPSHOTS };
});

/** Each drawn band's outline, by state id. */
function outlines(container: HTMLElement) {
  const byColor = new Map(h.value.workflow.map((s) => [s.color, s.id]));
  return Object.fromEntries(
    [...container.querySelectorAll('path.recharts-area-area')].map((path) => [
      byColor.get(path.getAttribute('fill')!)!,
      path.getAttribute('d')!,
    ]),
  );
}

/** The bands' ids from the top of the drawing down, by each one's top edge on the first day. */
function drawnTopDown(container: HTMLElement) {
  const top = (d: string) => Number(/^M[\d.]+,([\d.]+)/.exec(d)![1]);
  return Object.entries(outlines(container))
    .sort(([, a], [, b]) => top(a) - top(b))
    .map(([id]) => id);
}

const axisTop = (container: HTMLElement) =>
  Math.max(
    ...[...container.querySelectorAll('.recharts-yAxis-tick-labels text')].map((t) => Number(t.textContent)),
  );

const toggle = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name }));

/** Saves the workflow as the sidebar's editor does: each state's order is its place in the list. */
const editWorkflow = (states: WorkflowState[]) =>
  act(() => {
    h.value = { ...h.value, workflow: states.map((s, order) => ({ ...s, order })) };
    h.listeners.forEach((listener) => listener());
  });

describe('CFD band order', () => {
  it('draws Done at the bottom and Backlog on top', () => {
    const { container } = render(<CFDChart />);
    expect(drawnTopDown(container)).toEqual(['backlog', 'dev', 'review', 'done']);
  });

  it('puts bands back in their places: hide Backlog and Review, show Backlog, show Review', () => {
    const { container } = render(<CFDChart />);
    const before = outlines(container);
    toggle('Backlog');
    toggle('Review');
    expect(drawnTopDown(container)).toEqual(['dev', 'done']);
    toggle('Backlog');
    expect(drawnTopDown(container)).toEqual(['backlog', 'dev', 'done']);
    toggle('Review');
    expect(drawnTopDown(container)).toEqual(['backlog', 'dev', 'review', 'done']);
    expect(outlines(container)).toEqual(before);
  });

  it('keeps workflow order at every step of a walk through every set of hidden states', () => {
    const { container } = render(<CFDChart />);
    const drawnFor = new Map<string, ReturnType<typeof outlines>>();
    const hidden = new Set<string>();
    // Two passes, in different orders, each reaching all 16 sets by one toggle a step.
    const gray = [0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1, 0, 3];
    for (const i of [...gray, ...gray.map((n) => 3 - n)]) {
      const state = STATES[i];
      toggle(state.name);
      if (!hidden.delete(state.id)) hidden.add(state.id);
      const shown = STATES.map((s) => s.id).filter((id) => !hidden.has(id));
      expect(drawnTopDown(container)).toEqual(shown);
      // The same set is drawn the same way, whatever order led to it.
      const key = shown.join();
      if (drawnFor.has(key)) expect(outlines(container)).toEqual(drawnFor.get(key));
      else drawnFor.set(key, outlines(container));
    }
    expect(drawnFor.size).toBe(16);
  });

  it('leaves a hidden state out of the stack and the Y axis', () => {
    const { container } = render(<CFDChart />);
    expect(axisTop(container)).toBeGreaterThanOrEqual(52);
    toggle('Backlog');
    expect(outlines(container)).not.toHaveProperty('backlog');
    expect(axisTop(container)).toBeLessThan(40);
  });

  it('leaves a hidden state out of the tooltip, and lists one shown again', () => {
    const { container } = render(<CFDChart />);
    // recharts lists the rows by state id, not by stack order, so only which ones matter here.
    const names = () => {
      vi.useFakeTimers();
      act(() => {
        fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 400, clientY: 100 });
        vi.runAllTimers();
      });
      vi.useRealTimers();
      return [...container.querySelectorAll('.recharts-tooltip-item-name')].map((n) => n.textContent).sort();
    };
    expect(names()).toEqual(['Backlog', 'Dev', 'Done', 'Review']);
    toggle('Review');
    expect(names()).toEqual(['Backlog', 'Dev', 'Done']);
    toggle('Review');
    expect(names()).toEqual(['Backlog', 'Dev', 'Done', 'Review']);
  });

  // The workflow editor is beside the chart, so the chart is on screen while it changes.
  it('follows the workflow when a state is moved, added or removed', () => {
    const [backlog, dev, review, done] = STATES;
    const test: WorkflowState = { id: 'test', name: 'Test', color: '#000005', category: 'active', order: 0 };
    const { container } = render(<CFDChart />);
    editWorkflow([backlog, review, dev, done]);
    expect(drawnTopDown(container)).toEqual(['backlog', 'review', 'dev', 'done']);
    editWorkflow([backlog, review, dev, test, done]);
    expect(drawnTopDown(container)).toEqual(['backlog', 'review', 'dev', 'test', 'done']);
    toggle('Dev');
    editWorkflow([backlog, test, dev, done]);
    expect(drawnTopDown(container)).toEqual(['backlog', 'test', 'done']);
    toggle('Dev');
    expect(drawnTopDown(container)).toEqual(['backlog', 'test', 'dev', 'done']);
  });
});
