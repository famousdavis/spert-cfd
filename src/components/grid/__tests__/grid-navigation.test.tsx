// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom
//
// The data grid's keys, through the real GridTable and GridCell (count cells
// are type="number", whose selectionStart is always null — in Chrome and in
// jsdom alike, so these tests see what a browser does).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GridTable } from '../grid-table';
import type { Snapshot, WorkflowState } from '@/types';

const workflow: WorkflowState[] = [
  { id: 'b', name: 'Backlog', category: 'backlog', order: 0 },
  { id: 'a', name: 'Active', category: 'active', order: 1 },
  { id: 'd', name: 'Done', category: 'done', order: 2 },
] as WorkflowState[];

const snapshots: Snapshot[] = [
  { date: '2026-06-02', counts: { b: 10, a: 2, d: 20 } },
  { date: '2026-06-01', counts: { b: 12, a: 3, d: 17 } },
] as Snapshot[];

const onCellChange = vi.fn();

function renderGrid() {
  render(
    <GridTable
      snapshots={snapshots}
      workflow={workflow}
      showWipWarnings={false}
      onCellChange={onCellChange}
      onDeleteRow={vi.fn()}
      deletingDate={null}
      onConfirmDelete={vi.fn()}
      onCancelDelete={vi.fn()}
    />,
  );
}

const cell = (state: string, date: string) =>
  screen.getByRole('spinbutton', { name: `${state} count for ${date}` }) as HTMLInputElement;

/** Focus a cell, press a key; return whether the key's default was prevented. */
function press(el: HTMLInputElement, key: string, init: Partial<KeyboardEventInit> = {}) {
  el.focus();
  return !fireEvent.keyDown(el, { key, ...init });
}

beforeEach(() => { onCellChange.mockClear(); });

describe('data grid: ← and → in a count cell (FU-CFD C2)', () => {
  it('the cells are number inputs, whose selectionStart is null', () => {
    renderGrid();
    const el = cell('Active', '2026-06-02');
    expect(el.type).toBe('number');
    expect(el.selectionStart).toBeNull();
  });

  it('→ moves to the next cell in the row, and the key does nothing else', () => {
    renderGrid();
    expect(press(cell('Active', '2026-06-02'), 'ArrowRight')).toBe(true);
    expect(document.activeElement).toBe(cell('Done', '2026-06-02'));
  });

  it('← moves to the previous cell in the row, and the key does nothing else', () => {
    renderGrid();
    expect(press(cell('Active', '2026-06-01'), 'ArrowLeft')).toBe(true);
    expect(document.activeElement).toBe(cell('Backlog', '2026-06-01'));
  });

  it('→ in the last cell of a row stays there, and does not wrap to the next row', () => {
    renderGrid();
    const last = cell('Done', '2026-06-02');
    press(last, 'ArrowRight');
    expect(document.activeElement).toBe(last);
  });

  it('← in the first cell of a row stays there, and does not wrap to the row above', () => {
    renderGrid();
    const first = cell('Backlog', '2026-06-01');
    press(first, 'ArrowLeft');
    expect(document.activeElement).toBe(first);
  });

  it('with Shift, Alt, Ctrl or Cmd held, ← and → keep the browser\'s own behaviour', () => {
    renderGrid();
    const el = cell('Active', '2026-06-02');
    for (const mod of ['shiftKey', 'altKey', 'ctrlKey', 'metaKey'] as const) {
      for (const key of ['ArrowRight', 'ArrowLeft']) {
        expect(press(el, key, { [mod]: true })).toBe(false);
        expect(document.activeElement).toBe(el);
      }
    }
  });

  it('a count typed before → is saved, as with Tab', () => {
    renderGrid();
    const el = cell('Active', '2026-06-02');
    el.focus();
    fireEvent.change(el, { target: { value: '7' } });
    press(el, 'ArrowRight');
    expect(onCellChange).toHaveBeenCalledWith('2026-06-02', 'a', 7);
  });
});

describe('data grid: the other keys are unchanged', () => {
  it('↓ and Enter move down a row; ↑ moves up', () => {
    renderGrid();
    press(cell('Active', '2026-06-02'), 'ArrowDown');
    expect(document.activeElement).toBe(cell('Active', '2026-06-01'));
    press(cell('Done', '2026-06-02'), 'Enter');
    expect(document.activeElement).toBe(cell('Done', '2026-06-01'));
    press(cell('Backlog', '2026-06-01'), 'ArrowUp');
    expect(document.activeElement).toBe(cell('Backlog', '2026-06-02'));
  });

  it('Tab moves to the next cell and wraps to the next row; Shift+Tab goes back and wraps', () => {
    renderGrid();
    press(cell('Backlog', '2026-06-02'), 'Tab');
    expect(document.activeElement).toBe(cell('Active', '2026-06-02'));
    press(cell('Done', '2026-06-02'), 'Tab');
    expect(document.activeElement).toBe(cell('Backlog', '2026-06-01'));
    press(cell('Backlog', '2026-06-01'), 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(cell('Done', '2026-06-02'));
  });

  it('Escape leaves the grid', () => {
    renderGrid();
    const el = cell('Active', '2026-06-02');
    press(el, 'Escape');
    expect(document.activeElement).not.toBe(el);
  });
});
