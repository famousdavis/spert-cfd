// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { everything } from './page-load';
import { onlyShownHereText, prefsLeftText, unmarkedCopyText } from '../words';

// The states of real releases are in old-releases.test.ts.
async function load(): Promise<void> {
  vi.resetModules();
  await import('../boot');
}
const mine = () => Object.fromEntries(Object.entries(everything()).filter(([k]) => k.startsWith('spertcfd-acct:')).map(([k, v]) => [k.slice(14), v]));
const leftByCloud = {
  'spertcfd-storage-mode': 'cloud', 'spertcfd-has-uploaded-to-cloud': 'true', 'spertcfd-active-project': 'cloud1',
  'spert_tos_accepted_version': '12-31-2026', 'spert_tos_write_pending': 'true',
};
const put = (keys: Record<string, string>) => { for (const [k, v] of Object.entries(keys)) localStorage.setItem(k, v); };

beforeEach(() => localStorage.clear());
afterEach(() => { vi.restoreAllMocks(); });

describe('the boot', () => {
  it.each([
    ['nothing', {}, { oldMode: 'signed-out' }],
    ['a mode of cloud alone, which is no sign of a session', { 'spertcfd-storage-mode': 'cloud' }, { oldMode: 'cloud' }],
    ['an acceptance of an older version', { spert_tos_accepted_version: '10-26-2026' }, { oldMode: 'local-signed-in', hint: '1' }],
    ['a record still owed', { spert_tos_write_pending: 'true' }, { oldMode: 'signed-out', hint: '1' }],
    ['a record owed for the current version', { spert_tos_write_pending: 'true', spert_tos_accepted_version: '12-31-2026' }, { oldMode: 'local-signed-in', hint: '1', tosPending: '*' }],
    ['a record owed for an older version, which is owed no more', { spert_tos_write_pending: 'true', spert_tos_accepted_version: '10-26-2026' }, { oldMode: 'local-signed-in', hint: '1' }],
    ['a mode it does not know', { 'spertcfd-storage-mode': 'x', spert_tos_accepted_version: '12-31-2026' }, { oldMode: 'signed-out', hint: '1' }],
  ])('notes %s', async (_what, keys, notes) => {
    put(keys);
    await load();
    expect(mine()).toEqual({ boot: '1', ...notes });
    expect(everything()).toMatchObject(keys);
  });

  it('writes a note only where there is none', async () => {
    put({ ...leftByCloud, 'spertcfd-acct:oldMode': 'signed-out' });
    await load();
    expect(mine().oldMode).toBe('signed-out');
  });

  it('deletes the old keys on a later load, and the pointer only when it names no project here', async () => {
    put(leftByCloud);
    await load();
    expect(everything()).toMatchObject(leftByCloud);
    await load();
    expect(Object.keys(everything()).sort()).toEqual([
      'spert_tos_accepted_version', 'spertcfd-acct:boot', 'spertcfd-acct:hint', 'spertcfd-acct:oldMode', 'spertcfd-acct:tosPending',
    ]);
    put({ 'spertcfd-active-project': 'b1', 'cfd-lab': '{"projectIds":["b1"]}' });
    await load();
    expect(localStorage.getItem('spertcfd-active-project')).toBe('b1');
  });

  it.each(['oldMode', 'hint', 'tosPending', 'boot'])('a refused "%s": nothing is deleted, and it starts again at the next load', async (refused) => {
    put(leftByCloud);
    const real = Storage.prototype.setItem;
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (k === `spertcfd-acct:${refused}`) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, k, v);
    });
    await load();
    await load();
    expect(everything()).toMatchObject(leftByCloud);
    expect(mine()).not.toHaveProperty('boot');
    spy.mockRestore();
    await load();
    expect(mine()).toEqual({ boot: '1', oldMode: 'cloud', hint: '1', tosPending: '*' });
  });

  it.each(['getItem', 'setItem', 'removeItem', 'key'] as const)('never throws, though the browser refuses %s', async (call) => {
    put(leftByCloud);
    vi.spyOn(Storage.prototype, call).mockImplementation(() => { throw new DOMException('no', 'SecurityError'); });
    await expect(load()).resolves.toBeUndefined();
  });
});

it('this app’s own lines, as William approved them', () => {
  expect(prefsLeftText(1)).toBe("The color and archive of 1 project didn't come along: your account has reached its limit of 1,000.");
  expect(prefsLeftText(3)).toBe("The color and archive of 3 projects didn't come along: your account has reached its limit of 1,000.");
  expect(unmarkedCopyText(1)).toBe('The copy stayed in this browser, but this browser has no room to mark it as a copy.');
  expect(unmarkedCopyText(2)).toBe('The copies stayed in this browser, but this browser has no room to mark them as copies.');
  expect(onlyShownHereText(1)).toBe("Only the 1 project shown here when you're signed out can be kept. The others leave this browser.");
  expect(onlyShownHereText(2)).toBe("Only the 2 projects shown here when you're signed out can be kept. The others leave this browser.");
});
