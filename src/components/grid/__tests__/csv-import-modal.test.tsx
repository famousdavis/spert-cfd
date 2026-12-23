// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { CsvImportModal } from '../csv-import-modal';
import { MAX_IMPORT_FILE_SIZE } from '@/lib/constants';
import type { Snapshot, WorkflowState } from '@/types';

const workflow: WorkflowState[] = [
  { id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
  { id: 'done', name: 'Done', color: '#22c55e', category: 'done', order: 1 },
];

const onImport = vi.fn();
const onClose = vi.fn();

beforeEach(() => { vi.clearAllMocks(); });

function renderModal() {
  return render(
    <CsvImportModal workflow={workflow} snapshots={[]} onImport={onImport} onClose={onClose} />,
  );
}

/** `size` is what the file says its size is: a real one of megabytes parses too slowly for a busy test run */
function chooseFile(text: string, size?: number) {
  const input = document.getElementById('csv-import-file') as HTMLInputElement;
  const file = new File([text], 'data.csv', { type: 'text/csv' });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  fireEvent.change(input, { target: { files: [file] } });
}

describe('CsvImportModal — upload', () => {
  it('opens the file picker from a visible "Choose CSV file" button', () => {
    renderModal();
    const input = document.getElementById('csv-import-file') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Choose CSV file' }));
    expect(click).toHaveBeenCalledOnce();
  });

  it('states the accepted date formats before a file is chosen', () => {
    renderModal();
    expect(screen.getByText(/Dates as YYYY-MM-DD or M\/D\/YYYY/)).toBeTruthy();
  });

  it('loads a dropped CSV file', async () => {
    renderModal();
    const file = new File(['Date,Backlog\n2026-10-05,3'], 'data.csv', { type: 'text/csv' });
    fireEvent.drop(screen.getByRole('dialog'), { dataTransfer: { files: [file] } });
    expect(await screen.findByText(/Map each CSV column/)).toBeTruthy();
  });

  it('rejects a dropped file that is not a CSV', () => {
    renderModal();
    const file = new File(['{}'], 'project.json', { type: 'application/json' });
    fireEvent.drop(screen.getByRole('dialog'), { dataTransfer: { files: [file] } });
    expect(screen.getByRole('alert').textContent).toContain('"project.json" is not a CSV file');
  });

  it('refuses a file one byte over the limit, and names the limit', () => {
    renderModal();
    chooseFile('Date,Backlog\n2026-10-05,3', MAX_IMPORT_FILE_SIZE + 1);
    expect(screen.getByRole('alert').textContent).toBe('File too large. Maximum size is 5 MB.');
  });

  it.each([
    ['of 2 MB', 2 * 1024 * 1024],
    ['exactly at the limit', MAX_IMPORT_FILE_SIZE],
  ])('accepts a file %s', async (_what, size) => {
    renderModal();
    chooseFile('Date,Backlog\n2026-10-05,3', size);
    expect(await screen.findByText(/Map each CSV column/)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('CsvImportModal — confirm', () => {
  it('offers no import when no date is recognized, and shows why', async () => {
    renderModal();
    chooseFile("Date,Backlog\n10/13/2026',5\n13/10/2026,4");
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));

    expect(screen.getByRole('alert').textContent).toContain('Nothing can be imported');
    expect(screen.getByText(/2 rows skipped/).textContent).toContain(`"10/13/2026'", "13/10/2026"`);
    expect(screen.getByText(/Dates must be YYYY-MM-DD or M\/D\/YYYY/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Import/ })).toBeNull();
  });

  it('imports US-format dates as ISO and shows the date range', async () => {
    renderModal();
    chooseFile('Date,Backlog,Done\n10/5/2026,9,0\n10/30/2026,5,4');
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));

    expect(screen.getByText(/Dates: Oct 5, 2026 – Oct 30, 2026/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import 2 rows' }));
    expect(onImport.mock.calls[0][0].map((s: { date: string }) => s.date)).toEqual([
      '2026-10-05',
      '2026-10-30',
    ]);
  });

  it('goes back to the mapping step', async () => {
    renderModal();
    chooseFile('Date,Backlog\n2026-10-05,3');
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText(/Map each CSV column/)).toBeTruthy();
  });
});

describe('CsvImportModal — warnings on the last step', () => {
  const state = (id: string, name: string, order: number): WorkflowState => ({
    id, name, color: '#64748b', category: 'active', order,
  });
  // Out of order on purpose: the dialog lists states in workflow order
  const flow = [state('done', 'Done', 3), state('testing', 'Testing', 2), state('dev', 'In Dev', 1), state('backlog', 'Backlog', 0)];
  const HEADER = 'Date,Backlog,In Dev,Testing,Done';
  const TIP = 'To avoid this, choose Back to change the columns, or Cancel and correct the file.';

  function modal(states: WorkflowState[], snapshots: Snapshot[]) {
    return <CsvImportModal workflow={states} snapshots={snapshots} onImport={onImport} onClose={onClose} />;
  }

  /** Opens the last step for a file */
  async function confirm(text: string, snapshots: Snapshot[] = [], states = flow) {
    const view = render(modal(states, snapshots));
    chooseFile(text);
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    return view;
  }

  /** Every paragraph and list line under the "Ready to import" list, in reading order */
  function warnings(): string[] {
    const lines = Array.from(screen.getByRole('dialog').querySelectorAll('p, li'), (el) => el.textContent ?? '');
    const last = lines.findLastIndex((l) => /^\d+ rows? to import$|^Dates: |will be overwritten$/.test(l));
    return lines.slice(last + 1);
  }

  it('shows none for a clean file', async () => {
    await confirm(`${HEADER}\n2026-10-08,1,5.0,+4,007`);
    expect(warnings()).toEqual([]);
  });

  it('lists the counts that change', async () => {
    await confirm(`${HEADER}\n2026-10-09,1,"1,234",-3,2\n2026-10-08,1,2,,2`);
    expect(warnings()).toEqual([
      '3 counts in the file are not plain whole numbers. They will be imported like this:',
      'Oct 8, 2026, Testing: (blank) → 0',
      'Oct 9, 2026, In Dev: "1,234" → 1',
      'Oct 9, 2026, Testing: "-3" → 0',
      TIP,
    ]);
  });

  it('words one count that changes in the singular', async () => {
    await confirm(`${HEADER}\n2026-10-08,1,3.7,2,2`);
    expect(warnings()).toEqual([
      '1 count in the file is not a plain whole number. It will be imported like this:',
      'Oct 8, 2026, In Dev: "3.7" → 3',
      TIP,
    ]);
  });

  it('lists five lines at most, then how many more', async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => `2026-10-${10 + i},1,x${i},2,2`).join('\n');
    const view = await confirm(`${HEADER}\n${rows(5)}`);
    expect(warnings()).toHaveLength(1 + 5 + 1);
    expect(warnings()[5]).toBe('Oct 14, 2026, In Dev: "x4" → 0');
    view.unmount();

    await confirm(`${HEADER}\n${rows(17)}`);
    expect(warnings()).toHaveLength(1 + 5 + 1 + 1);
    expect(warnings().slice(5)).toEqual(['Oct 14, 2026, In Dev: "x4" → 0', 'and 12 more', TIP]);
  });

  it('shows the file\'s text as plain text, cut to 20 characters', async () => {
    await confirm(`${HEADER}\n2026-10-08,1,<b>bold</b>,abcdefghijklmnopqrs😀tail,2`);
    expect(warnings().slice(1, 3)).toEqual([
      'Oct 8, 2026, In Dev: "<b>bold</b>" → 0',
      'Oct 8, 2026, Testing: "abcdefghijklmnopqrs😀…" → 0',
    ]);
    expect(screen.getByRole('dialog').querySelector('b')).toBeNull();
  });

  it('does not cut a text of exactly 20 characters', async () => {
    await confirm(`${HEADER}\n2026-10-08,1,abcdefghijklmnopqrst,2,2`);
    expect(warnings()[1]).toBe('Oct 8, 2026, In Dev: "abcdefghijklmnopqrst" → 0');
  });

  const twoDays: Snapshot[] = [
    { date: '2026-10-08', counts: { backlog: 9, dev: 1, testing: 6, done: 0 } },
    { date: '2026-10-09', counts: { backlog: 8, dev: 1, testing: 4, done: 0 } },
  ];

  it('says which state has no column, and lists the counts the project loses', async () => {
    await confirm('Date,Backlog,In Dev,Done\n2026-10-08,1,2,3\n2026-10-09,1,2,3', twoDays);
    expect(warnings()).toEqual([
      'No column is mapped to Testing. Its count will be 0 on every imported date.',
      'This replaces 2 counts your project has now:',
      'Oct 8, 2026, Testing: 6 → 0',
      'Oct 9, 2026, Testing: 4 → 0',
      TIP,
    ]);
  });

  it('words one lost count in the singular', async () => {
    await confirm('Date,Backlog,In Dev,Done\n2026-10-08,1,2,3', twoDays);
    expect(warnings().slice(1)).toEqual([
      'This replaces 1 count your project has now:',
      'Oct 8, 2026, Testing: 6 → 0',
      TIP,
    ]);
  });

  it('lists five lost counts at most, then how many more', async () => {
    const days = Array.from({ length: 6 }, (_, i) => `2026-10-${10 + i}`);
    await confirm(
      `Date,Backlog,In Dev,Done\n${days.map((d) => `${d},1,2,3`).join('\n')}`,
      days.map((date) => ({ date, counts: { testing: 7 } })),
    );
    expect(warnings()[1]).toBe('This replaces 6 counts your project has now:');
    expect(warnings().slice(6)).toEqual(['Oct 14, 2026, Testing: 7 → 0', 'and 1 more', TIP]);
  });

  it.each([
    [2, 'State 1 or State 2'],
    [3, 'State 1, State 2 or State 3'],
    [5, 'State 1, State 2, State 3, State 4 or State 5'],
    [6, 'State 1, State 2, State 3, State 4, State 5 and 1 more'],
    [9, 'State 1, State 2, State 3, State 4, State 5 and 4 more'],
  ])('names %i states with no column, and says nothing of lost counts when there are none', async (n, names) => {
    const states = Array.from({ length: n + 1 }, (_, i) => state(`s${i}`, `State ${i}`, i));
    await confirm('Date,State 0\n2026-10-08,1', [], states);
    expect(warnings()).toEqual([
      `No column is mapped to ${names}. Their counts will be 0 on every imported date.`,
      TIP,
    ]);
  });

  it('shows both warnings together, with the advice once, under the last', async () => {
    await confirm('Date,Backlog,In Dev,Done\n2026-10-08,1,,3\nbaddate,1,2,3', twoDays);
    expect(warnings()).toEqual([
      '1 row skipped — date not recognized: "baddate"',
      'Dates must be YYYY-MM-DD or M/D/YYYY (month first).',
      '1 count in the file is not a plain whole number. It will be imported like this:',
      'Oct 8, 2026, In Dev: (blank) → 0',
      'No column is mapped to Testing. Its count will be 0 on every imported date.',
      'This replaces 1 count your project has now:',
      'Oct 8, 2026, Testing: 6 → 0',
      TIP,
    ]);
  });

  it('imports with warnings showing, and passes on the same snapshots as before', async () => {
    await confirm('Date,Backlog,In Dev,Done\n2026-10-09,"1,234",,3\n2026-10-10,-3,3.7,007', twoDays);
    expect(warnings()).toContain(TIP);
    fireEvent.click(screen.getByRole('button', { name: 'Import 2 rows' }));
    // As v0.27.1 stored them: see csv-stored-values.test.ts
    expect(onImport).toHaveBeenCalledExactlyOnceWith([
      { date: '2026-10-08', counts: { backlog: 9, dev: 1, testing: 6, done: 0 } },
      { date: '2026-10-09', counts: { backlog: 1, dev: 0, testing: 0, done: 3 } },
      { date: '2026-10-10', counts: { backlog: 0, dev: 3, testing: 0, done: 7 } },
    ]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('follows the project while the last step is open', async () => {
    const view = await confirm('Date,Backlog,In Dev,Done\n2026-10-08,1,2,3', twoDays);
    expect(warnings()).toContain('Oct 8, 2026, Testing: 6 → 0');

    view.rerender(modal(flow, [{ date: '2026-10-08', counts: { testing: 11 } }]));
    expect(warnings()).toContain('Oct 8, 2026, Testing: 11 → 0');

    view.rerender(modal(flow, []));
    expect(warnings()).toEqual([
      'No column is mapped to Testing. Its count will be 0 on every imported date.',
      TIP,
    ]);
  });
});
