// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// The account's dialog frame: focus in and back, Tab and Escape kept by the innermost, and nothing closing a busy one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AccountModal } from '../account-modal';

afterEach(cleanup);
const key = (name: string, more = {}) => fireEvent.keyDown(document.activeElement ?? document, { key: name, ...more });
const focused = () => document.activeElement?.textContent;

function Page({ first = true, second = false, busy = false, onFirst = vi.fn(), onSecond = vi.fn() }) {
  return (
    <>
      <button data-sf="chip">Chip</button>
      {first && <AccountModal title="First" onClose={onFirst} busy={busy}><button disabled={busy}>One</button><button disabled={busy}>Two</button></AccountModal>}
      {second && <AccountModal title="Second" onClose={onSecond} returnFocus><button>Three</button></AccountModal>}
    </>
  );
}

it('its title takes focus, and names it; focus goes to the chip when it closes', () => {
  const r = render(<Page />);
  expect(focused()).toBe('First');
  expect(screen.getByRole('dialog', { name: 'First' }).getAttribute('aria-modal')).toBe('true');
  r.rerender(<Page first={false} />);
  expect(focused()).toBe('Chip');
});

it('Tab and Shift+Tab go round inside it', () => {
  render(<Page />);
  const close = screen.getByRole('button', { name: 'Close' });
  screen.getByText('Two').focus();
  key('Tab');
  expect(document.activeElement).toBe(close);
  key('Tab', { shiftKey: true });
  expect(focused()).toBe('Two');
});

it('one over another: Escape and Tab are the innermost\'s; closed, focus goes back to where it was', () => {
  const [onFirst, onSecond] = [vi.fn(), vi.fn()];
  const r = render(<Page />);
  screen.getByText('One').focus();
  r.rerender(<Page second onFirst={onFirst} onSecond={onSecond} />);
  expect(focused()).toBe('Second');
  screen.getByText('Three').focus();
  key('Tab');
  expect(screen.getByRole('dialog', { name: 'Second' }).contains(document.activeElement)).toBe(true);
  key('Escape');
  expect([onFirst, onSecond].map((f) => f.mock.calls.length)).toEqual([0, 1]);
  r.rerender(<Page onFirst={onFirst} onSecond={onSecond} />);
  expect(focused()).toBe('One');
  key('Escape');
  expect(onFirst).toHaveBeenCalledTimes(1);
});

describe('busy', () => {
  it.each([
    ['Escape', () => key('Escape')],
    ['×', () => fireEvent.click(screen.getByRole('button', { name: 'Close' }))],
    ['a press beside it', () => { fireEvent.mouseDown(screen.getByTestId('account-backdrop')); fireEvent.click(screen.getByTestId('account-backdrop')); }],
  ])('%s closes it only when nothing runs', (_how, act) => {
    const onFirst = vi.fn();
    const r = render(<Page busy onFirst={onFirst} />);
    act();
    expect(onFirst).not.toHaveBeenCalled();
    r.rerender(<Page onFirst={onFirst} />);
    act();
    expect(onFirst).toHaveBeenCalledTimes(1);
  });

  it('Tab does not leave it', () => {
    render(<Page busy />);
    expect(key('Tab')).toBe(false); // the browser's own move is prevented
  });
});
