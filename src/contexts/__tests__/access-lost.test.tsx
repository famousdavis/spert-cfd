// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// Access to the open project is lost while something of it is unsent, on the whole page (SPEC §5.5, §6): the tab empties
// and stays empty, whatever becomes of the save, until the page asks for the project anew. What was lost is said.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib());
vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation);

import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { click, loadApp, pageSettles, tiles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, putInAccount } from '@/lib/account/__tests__/page-load';

const EMPTY = 'Open a project from the Projects tab to view its CFD.';
const LOST = 'Some changes in this tab weren\'t saved.';
const PROJECT = 'spertcfd_projects/c1';
const main = () => document.querySelector('main')!.textContent!;
const cells = () => screen.queryAllByRole('spinbutton', { hidden: true }).filter((c) => c.closest('table')) as HTMLInputElement[];
const later = async (ms: number) => { await act(() => vi.advanceTimersByTimeAsync(ms)); await pageSettles(); };
const members = (to: Record<string, string>) => { world().docs.get(PROJECT)!.members = to; };

/** From now on the project is on the screen in no frame, not only at the end. */
function watchTheScreen(): () => boolean {
  let drawn = false;
  const look = () => { drawn ||= cells().length > 0 || !main().includes(EMPTY); };
  const observer = new MutationObserver(look);
  observer.observe(document.querySelector('main')!, { childList: true, subtree: true, characterData: true });
  return () => { look(); observer.disconnect(); return drawn; };
}

beforeEach(async () => {
  newWorld();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  putInAccount('ana', aProject('c1', 'Shared'), { members: { ana: 'owner', ben: 'editor' } });
  putInAccount('ben', aProject('c2', 'His own'));
  localStorage.setItem('spertcfd-acct:hint', '1');
  accept();
  world().currentUser = person('ben');
  await loadApp();
  await click(/^Open CFD for Shared/);
  expect(cells().length).toBeGreaterThan(0);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('the open project is taken away', () => {
  it.each([
    ['a change made with no connection, and then back online', async () => {
      world().online = false;
      await click('Add Row');
      await click('Add');
      await later(3_000);
      members({ ana: 'owner' });
      act(() => world().connect());
    }],
    ['a change made within 200 ms of it', async () => {
      await click('Add Row');
      await click('Add');
      members({ ana: 'owner' });
      act(() => world().tell());
    }],
    ['a number typed, and not left yet', async () => {
      act(() => cells()[0].focus());
      fireEvent.change(cells()[0], { target: { value: '77' } });
      members({ ana: 'owner' });
      act(() => world().tell());
    }],
  ])('%s: the tab stays empty, and the lost change is said', async (_what, happen) => {
    await happen();
    await pageSettles();
    expect(main()).toContain(EMPTY);
    const drawnAgain = watchTheScreen();
    await later(40_000);
    await later(40_000);
    expect(drawnAgain()).toBe(false);
    expect(document.querySelector('[data-sf="notices"]')!.textContent).toContain(LOST);
    await click('Projects');
    expect(tiles()).toEqual(['His own']);
  });

  it('given back, and opened again: it is shown, and follows the account', async () => {
    const shared = { ana: 'owner', ben: 'editor' };
    members({ ana: 'owner' });
    act(() => world().tell());
    await pageSettles();
    expect(main()).toContain(EMPTY);
    members(shared);
    act(() => world().tell());
    await pageSettles();
    await click('Projects');
    await click('Open CFD for His own');
    await click('Projects');
    await click(/^Open CFD for Shared/);
    expect(cells()[0].value).toBe('3');
    const doc = world().docs.get(PROJECT)!;
    doc.snapshots = [{ date: '2026-01-05', counts: { s1: 8, s2: 1 } }];
    doc.updatedAt = '2026-12-02T00:00:00.000Z';
    act(() => world().tell());
    await pageSettles();
    expect(cells()[0].value).toBe('8');
  });
});
