// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// @vitest-environment jsdom

// One tab runs Connect AI (v0.28.0): with two, the copies of both would take turns on the server, and the assistant
// would read now one tab's project and now the other's closed one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { person, settle } from '@/lib/account/__tests__/fake-suite';
import { deleteProject, loadProject, saveProject } from '@/lib/storage';
import { aProject, putInBrowser } from '@/lib/account/__tests__/page-load';
import { newRelay, relay } from './relay';
import { closeTabs, openTab, pass } from './tabs';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib({}));
vi.mock('firebase/functions', async () => (await import('./relay')).functionsModule);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-06-18T12:00:00Z') });
  newRelay();
  vi.spyOn(console, 'error').mockImplementation(() => {});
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
  });

  it('an edit made in the second tab, signed out, reaches the assistant', async () => {
    const first = await openTab();
    await first.connect();
    const second = await openTab();
    await second.edit({ snapshots: [{ date: '2026-06-01', counts: { s1: 9, s2: 9 } }] });
    await pass(2_000);
    expect(first.page.project!.snapshots[0].date).toBe('2026-01-05'); // the tab that sends has not heard of it
    expect(relay().copy!.snapshots).toEqual([{ date: '2026-06-01', counts: { s1: 9, s2: 9 } }]);
    expect(relay().copies).toHaveLength(2);
  });

  it('the second tab says whether the paired project is open in the first', async () => {
    const first = await openTab();
    await first.connect();
    const second = await openTab();
    expect(second.getAi()).toMatchObject({ phase: 'elsewhere', openThere: true, paired: { projectId: 'p1', name: 'Checkout' } });
    await first.open('p2');
    expect(second.getAi().openThere).toBe(false);
    await first.open('p1');
    expect(second.getAi().openThere).toBe(true);
  });

  it('the second tab hears that an assistant is connected, for its button', async () => {
    const first = await openTab();
    await first.connect();
    const second = await openTab();
    expect(second.getAi().assistant).toBe(false);
    relay().assistant(relay().id);
    expect([first.getAi().assistant, second.getAi().assistant]).toEqual([true, true]);
  });

  it('Disconnect in the second tab ends it: the record first, and the first tab sends nothing more', async () => {
    const first = await openTab();
    await first.connect();
    const second = await openTab();
    const { id } = relay();
    void second.endAi();
    expect(localStorage.getItem('spertcfd-ai-session')).toBeNull(); // at once, before the server has answered
    await settle();
    expect(relay().sessions()).toEqual([]);
    expect(relay().teardowns()).toEqual([id]);
    expect([first.getAi().phase, second.getAi().phase]).toEqual(['none', 'none']);
    const before = relay().asked.length;
    await first.edit({ name: 'Renamed' });
    await pass(120_000);
    expect(relay().asked).toHaveLength(before);
    expect(await second.connect()).toBe('started'); // the first tab let go of the lock
    expect(first.getAi().phase).toBe('elsewhere');
  });

  it.each<[string, (record: string) => void]>([
    ['is gone', () => localStorage.removeItem('spertcfd-ai-session')],
    ['is another one', (record) => localStorage.setItem('spertcfd-ai-session', record.replace(relay().id, crypto.randomUUID()))],
  ])('before each send, a tab that has not heard of it looks whether the record %s', async (_what, change) => {
    const first = await openTab();
    await first.connect();
    await first.edit({ name: 'Renamed' });
    // No event tells this tab: it was asleep, or the event is still on its way.
    vi.mocked(Storage.prototype.removeItem).mockRestore();
    vi.mocked(Storage.prototype.setItem).mockRestore();
    change(localStorage.getItem('spertcfd-ai-session')!);
    await pass(2_000);
    expect(relay().copies).toHaveLength(1);
    expect(first.getAi().phase).not.toBe('here');
  });

  it('before each send, it looks whose page it is', async () => {
    const first = await openTab();
    await first.connect();
    await first.edit({ name: 'Renamed' });
    // Whatever brought it: a sign-in ends the session first, and this holds without that.
    first.patchSession({ status: 'signedIn', user: person('ana') });
    await pass(2_000);
    expect(relay().copies).toHaveLength(1);
  });

  it('when the tab that ran it closes, the other takes it over and sends its own copy at once', async () => {
    const first = await openTab();
    await first.connect();
    const { id } = relay();
    const second = await openTab();
    await second.open('p2');
    first.close();
    await settle();
    expect(second.getAi().phase).toBe('here');
    expect(relay().id).toBe(id);
    expect(relay().copy!.paired).toMatchObject({ name: 'Checkout', open: false });
    await second.open('p1');
    expect(relay().copy!.paired.open).toBe(true);
    expect(relay().teardowns()).toEqual([]);
  });

  it('when that tab closes with nothing recorded, a waiting tab lets go', async () => {
    const first = await openTab();
    await first.connect();
    const second = await openTab();
    await second.endAi();
    first.close();
    await settle();
    expect(second.getAi().phase).toBe('none');
    const third = await openTab();
    expect(await third.connect()).toBe('started');
  });

  it('Connect pressed in both at once starts one session, and the other tab says why it did not', async () => {
    const [first, second] = [await openTab(), await openTab()];
    const pressed = [first.connect('p1'), second.connect('p2')];
    expect(await Promise.all(pressed)).toEqual(['started', 'failed']);
    await settle();
    expect(relay().sessions()).toHaveLength(1);
    expect(second.getAi()).toMatchObject({ phase: 'elsewhere', problem: 'elsewhere', paired: { projectId: 'p1' } });
  });

  it('a delete made in the second tab, signed out, ends it', async () => {
    const first = await openTab();
    await first.connect();
    const second = await openTab();
    await second.open('p2');
    await second.relist(() => deleteProject('p1'));
    expect(relay().sessions()).toEqual([]);
    expect(first.getAi().phase).toBe('none');
  });

  it('a rename made in the second tab reaches the copy of a project that is not open', async () => {
    const first = await openTab();
    await first.connect();
    await first.open('p2');
    await openTab();
    saveProject({ ...loadProject('p1')!, name: 'Payments' });
    await pass(2_000);
    expect(relay().copy!.paired).toMatchObject({ name: 'Payments', open: false });
  });
});

describe('without Web Locks', () => {
  beforeEach(() => { Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }); });

  it('a session starts and is sent, and the next page load ends it', async () => {
    const first = await openTab();
    expect(await first.connect()).toBe('started');
    await pass(60_000);
    expect(relay().copy!.paired.open).toBe(true);
    first.close();
    const next = await openTab({ beside: false });
    expect(relay().sessions()).toEqual([]);
    expect(next.getAi().phase).toBe('none');
  });

  it('Connect in both at once leaves one session, and the other is ended', async () => {
    const [first, second] = [await openTab(), await openTab()];
    await Promise.all([first.connect('p1'), second.connect('p2')]);
    await pass(60_000);
    expect(relay().sessions()).toHaveLength(1);
    expect([first.getAi().phase, second.getAi().phase].sort()).toEqual(['elsewhere', 'here']);
  });
});
