// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// @vitest-environment jsdom

// One tab runs Connect AI (v0.28.0): with two, the copies of both would take turns on the server, and the assistant
// would read now one tab's project and now the other's closed one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '@/lib/account/__tests__/fake-suite';
import { aProject, putInBrowser } from '@/lib/account/__tests__/page-load';
import { newRelay, relay } from './relay';
import { closeTabs, openTab, pass } from './tabs';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib({}));
vi.mock('firebase/functions', async () => (await import('./relay')).functionsModule);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-06-18T12:00:00Z') });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  newRelay();
  putInBrowser(aProject('p1', 'Checkout'), aProject('p2', 'Search'));
  localStorage.setItem('spertcfd-active-project', 'p1');
});
afterEach(() => {
  closeTabs();
  expect(relay().faults).toEqual([]);
  vi.useRealTimers();
});

describe('two tabs, one session', () => {
  it('only the tab that connected sends', async () => {
    const first = await openTab();
    expect(await first.connect()).toBe('started');
    const second = await openTab();
    await second.open('p2');
    await pass(5_000);
    // The second tab has another project open: a copy of its own would say that the paired one is closed.
    expect(relay().copies.map((c) => c.paired.open)).toEqual([true]);
    expect([first.getAi().phase, second.getAi().phase]).toEqual(['here', 'elsewhere']);
    await settle();
  });
});
