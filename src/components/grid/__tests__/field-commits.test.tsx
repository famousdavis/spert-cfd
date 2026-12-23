// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom
/**
 * v0.27.0: a field gives a value only when its draft differs from the last
 * value it took or committed. The save queue takes what a field gives as the
 * person's change, so a click in and out must give nothing, or it would write
 * an old value over a collaborator's.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { GridCell } from '../grid-cell';
import { StateRow } from '@/components/workflow/state-row';
import type { WorkflowState } from '@/types';

const updateSnapshots = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/active-project-context', () => ({
  useActiveProject: () => ({
    project: { name: 'A' },
    workflow: [{ id: 's1', name: 'S1', color: '#111111', category: 'active', order: 0 }],
    snapshots: [{ date: '2026-12-01', counts: { s1: 20 } }],
    settings: { gridSortNewestFirst: true, showWipWarnings: true },
    updateSnapshots,
    updateSettings: vi.fn(),
  }),
}));
import { DataGrid } from '../data-grid';

const given = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
});
const no = () => {};

let deliverCount: (n: number) => void;
/** A cell on a store that takes what it gives; `deliverCount` is a collaborator's value arriving. */
function Cell({ start }: { start: number }) {
  const [value, setValue] = useState(start);
  // eslint-disable-next-line react-hooks/globals -- the test's own handle on the store
  deliverCount = setValue;
  const take = (n: number) => {
    given(n);
    setValue(n);
  };
  return (
    <table><tbody><tr>
      <GridCell fieldId="d-s" value={value} onChange={take} onKeyDown={no} inputRef={no} isWipViolation={false} ariaLabel="cell" />
    </tr></tbody></table>
  );
}

let deliverState: (patch: Partial<WorkflowState>) => void;
function Row() {
  const [state, setState] = useState<WorkflowState>({ id: 's1', name: 'Doing', color: '#111111', category: 'active', order: 0, wipLimit: 3 });
  const patch = (change: Partial<WorkflowState>) => setState((s) => ({ ...s, ...change }));
  // eslint-disable-next-line react-hooks/globals -- the test's own handle on the store
  deliverState = patch;
  return (
    <StateRow
      state={state} isFirst isLast={false} canDelete deleteWarning={false}
      onRename={(name) => { given(name); patch({ name }); }}
      onSetWipLimit={(wipLimit) => { given(wipLimit); patch({ wipLimit }); }}
      onSetColor={no} onSetCategory={no} onMoveUp={no} onMoveDown={no} onDelete={no}
    />
  );
}

const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const enter = (input: HTMLElement) => fireEvent.keyDown(input, { key: 'Enter' });
const values = () => given.mock.calls.map(([value]) => value);

describe('a count', () => {
  const cell = () => screen.getByLabelText<HTMLInputElement>('cell');

  it.each([[undefined, '5'], [9, '9']])('in and out, nothing typed, a collaborator\'s %s arriving meanwhile: nothing is given, and it shows %s', (arrives, shows) => {
    render(<Cell start={5} />);
    act(() => cell().focus());
    if (arrives !== undefined) act(() => deliverCount(arrives));
    act(() => cell().blur());
    expect(values()).toEqual([]);
    expect(cell().value).toBe(shows);
  });

  it('Enter gives it once, though a blur follows; changed back, once more', () => {
    render(<Cell start={1} />);
    for (const value of ['11', '1']) {
      act(() => cell().focus());
      type(cell(), value);
      enter(cell());
    }
    expect(values()).toEqual([11, 1]);
  });

  it('Enter, while the store has not taken it yet: the cell goes on showing it', () => {
    render(<table><tbody><tr>
      <GridCell fieldId="d-s" value={1} onChange={given} onKeyDown={no} inputRef={no} isWipViolation={false} ariaLabel="cell" />
    </tr></tbody></table>);
    act(() => cell().focus());
    type(cell(), '11');
    enter(cell());
    expect(values()).toEqual([11]);
    expect(cell().value).toBe('11');
  });

  it('a blur gives what was typed, once', () => {
    render(<Cell start={1} />);
    act(() => cell().focus());
    type(cell(), '7');
    act(() => cell().blur());
    expect(values()).toEqual([7]);
  });

  it('an unmount gives what was typed, and nothing when nothing was', () => {
    const typed = render(<Cell start={1} />);
    act(() => cell().focus());
    type(cell(), '8');
    typed.unmount();
    expect(values()).toEqual([8]);

    const untouched = render(<Cell start={1} />);
    act(() => cell().focus());
    act(() => deliverCount(9));
    untouched.unmount();
    expect(values()).toEqual([8]);
  });
});

describe('a WIP limit', () => {
  const limit = () => screen.getByLabelText<HTMLInputElement>(/WIP:/i);

  it.each([[undefined, '3'], [4, '4']])('in and out, nothing typed, a collaborator\'s %s arriving meanwhile: nothing is given, and it shows %s', (arrives, shows) => {
    render(<Row />);
    act(() => limit().focus());
    if (arrives !== undefined) act(() => deliverState({ wipLimit: arrives }));
    act(() => limit().blur());
    expect(values()).toEqual([]);
    expect(limit().value).toBe(shows);
  });

  it('Enter gives it once', () => {
    render(<Row />);
    act(() => limit().focus());
    type(limit(), '9');
    enter(limit());
    expect(values()).toEqual([9]);
  });
});

describe('a state\'s name', () => {
  const open = () => fireEvent.click(screen.getByTitle('Click to rename'));
  const name = () => screen.getByRole<HTMLInputElement>('textbox');

  it('opened, a collaborator\'s rename arriving, and left: nothing is given, and it shows theirs', () => {
    render(<Row />);
    open();
    act(() => deliverState({ name: 'In Progress' }));
    act(() => name().blur());
    expect(values()).toEqual([]);
    expect(screen.getByTitle('Click to rename').textContent).toBe('In Progress');
  });

  it('typed: given once', () => {
    render(<Row />);
    open();
    type(name(), 'Doing now');
    enter(name());
    expect(values()).toEqual(['Doing now']);
  });
});

it('Add Row says that the page filled its counts', () => {
  render(<DataGrid />);
  fireEvent.click(screen.getByRole('button', { name: /add row/i }));
  fireEvent.click(screen.getByRole('button', { name: /^add$/i }));
  expect(updateSnapshots).toHaveBeenCalledOnce();
  expect(updateSnapshots.mock.calls[0][1]).toEqual({ filled: true });
});
