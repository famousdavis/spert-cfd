// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// What a session writes, when it sends, and when it is taken up again (v0.28.0).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firestore, person, settle, world } from '@/lib/account/__tests__/fake-suite';
import { aProject, accept, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';
import { goOffline, goOnline, newRelay, relay } from './relay';
import { closeTabs, openTab, pass, type Tab } from './tabs';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib({}));
vi.mock('firebase/functions', async () => (await import('./relay')).functionsModule);

const RECORD = 'spertcfd-ai-session';
const record = () => JSON.parse(localStorage.getItem(RECORD) ?? 'null');
const HOUR = 3_600_000;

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

/** Ana, signed in, with the shared project `team` open. */
async function signedIn(): Promise<Tab> {
  accept();
  localStorage.setItem('spertcfd-acct:hint', '1');
  world().currentUser = person('ana');
  putInAccount('ana', aProject('team', 'Team'));
  putInAccount('ana', aProject('other', 'Other'));
  const tab = await openTab();
  await tab.open('team');
  return tab;
}
async function connected(): Promise<Tab> {
  const tab = await openTab();
  expect(await tab.connect()).toBe('started');
  return tab;
}
/** The page is loaded again. */
async function reload(tab: Tab): Promise<Tab> {
  tab.close();
  return openTab({ beside: false });
}
const writes = (how: string) => relay().asked.filter((a) => a.how === how && !a.path.includes('/snapshot/'));

describe('what is written', () => {
  it('a session has the ten fields, and a random id in place of the project\'s own', async () => {
    await connected();
    const [create] = writes('set');
    expect(Object.keys(create.data).sort()).toEqual([
      'appId', 'appVersion', 'browserConnectedAt', 'consentRead', 'consentWrite', 'createdAt', 'expiresAt', 'lastActiveAt', 'lastSeq', 'openProductId',
    ]);
    expect(create.data).toMatchObject({ appId: 'cfd', consentRead: true, consentWrite: false, lastSeq: 0 });
    expect(create.data.expiresAt.getTime() - Date.now()).toBe(7 * 24 * HOUR);
    expect(create.data.openProductId).toMatch(/^[\w-]{21}$/);
    expect(relay().copy!.paired.id).toBe(create.data.openProductId);
    expect(JSON.stringify([create, relay().copy])).not.toContain('"p1"'); // in its quotes: a random id can hold "p1"
    expect(create.path.split('/')[1]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('openProductId is in no update, whatever happens while connected', async () => {
    const tab = await connected();
    await tab.open('p2');
    await tab.open('p1');
    await tab.edit({ name: 'Renamed' });
    await pass(90_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    goOffline();
    await pass(60_000);
    goOnline();
    await pass(60_000);
    const again = await reload(tab);
    await pass(60_000);
    await again.endAi();
    const updates = writes('update');
    expect(updates.length).toBeGreaterThan(6);
    for (const u of updates) expect(Object.keys(u.data).sort()).toEqual(['browserConnectedAt', 'expiresAt', 'lastActiveAt']);
  });

  it('the heartbeat goes every 30 seconds, and when the tab becomes visible', async () => {
    await connected();
    const before = writes('update').length;
    await pass(90_000);
    expect(writes('update')).toHaveLength(before + 3);
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(writes('update')).toHaveLength(before + 4);
  });

  it('heartbeats do not pile up while the server does not answer', async () => {
    await connected();
    world().online = false;
    await pass(300_000);
    expect(world().writes.filter((w) => w.asked?.how === 'update')).toHaveLength(1);
  });

  it('nothing it keeps in this browser is a code or a token hash, nor is anything it logs', async () => {
    const tab = await connected();
    const code = await tab.newPairingCode();
    relay().assistant(relay().id, { tokenHash: 'SECRET-HASH' });
    await pass(40_000);
    // The SDK's own errors can quote the document they refuse.
    const refusal = Object.assign(new Error('refused: PROJECT-DATA'), { code: 'invalid-argument', data: 'PROJECT-DATA' });
    firestore.setDoc.mockRejectedValueOnce(refusal);
    await tab.edit({ name: 'Renamed' });
    await pass(2_000);
    relay().answers = 'no';
    void tab.endAi();
    await pass(20_000);
    const kept = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
      + vi.mocked(console.error).mock.calls.flat().map((a) => `${a} ${JSON.stringify(a)}`).join();
    expect(code).toMatch(/^amber-river/);
    expect(vi.mocked(console.error)).toHaveBeenCalled();
    expect(kept).toContain('invalid-argument');
    expect(kept).not.toContain('PROJECT-DATA');
    expect(kept).not.toContain('amber-river');
    expect(kept).not.toContain('SECRET-HASH');
    expect(JSON.stringify(tab.getAi())).not.toContain('SECRET-HASH');
  });
});

describe('when the copy is sent', () => {
  it('2 seconds after the last change', async () => {
    const tab = await connected();
    await tab.edit({ name: 'A' });
    await pass(1_500);
    await tab.edit({ name: 'B' });
    await pass(1_900);
    expect(relay().copies).toHaveLength(1);
    await pass(100);
    expect(relay().copies.map((c) => c.paired.name)).toEqual(['Checkout', 'B']);
    expect(relay().copies[0].revision).not.toBe(relay().copies[1].revision);
  });

  it('when the period of the metrics changes', async () => {
    const tab = await connected();
    await tab.edit({ settings: { ...tab.page.project!.settings, metricsPeriod: { kind: 'days', value: 14 } } });
    await pass(2_000);
    expect(relay().copy!.metrics![0]).toMatchObject({ label: 'Last 14 days', currentInApp: true });
  });

  it('at once when the paired project is opened or left; then the copy only names it', async () => {
    const tab = await connected();
    await tab.open('p2');
    expect(relay().copy).toMatchObject({ paired: { name: 'Checkout', open: false } });
    expect(relay().copy).not.toHaveProperty('workflow');
    await tab.open('p1');
    expect(relay().copy).toMatchObject({ paired: { open: true }, snapshots: [{ date: '2026-01-05' }] });
    expect(relay().teardowns()).toEqual([]);
  });

  it('never with what the page still holds of another project, on the way back to the paired one', async () => {
    const tab = await signedIn();
    putInAccount('ana', aProject('other', 'Other', { snapshots: [{ date: '2026-02-02', counts: { s1: 77, s2: 77 } }] }));
    await tab.connect();
    await tab.open('other');
    expect(tab.page.project!.snapshots[0].counts.s1).toBe(77);
    const before = relay().copies.length;
    world().holds = (what) => what === 'get spertcfd_projects/team';
    await tab.open('team', { wait: false });
    await pass(5_000); // Team is the open one, and the page still holds Other
    expect([tab.page.activeId, tab.page.project!.id]).toEqual(['team', 'other']);
    expect(relay().copies).toHaveLength(before);
    world().release();
    await settle();
    expect(relay().copies.length).toBeGreaterThan(before);
    for (const copy of relay().copies) expect(JSON.stringify(copy)).not.toMatch(/"Other"|:77/);
    expect(relay().copy).toMatchObject({ paired: { name: 'Team', open: true }, snapshots: [{ date: '2026-01-05' }] });
  });

  it('not when nothing the assistant reads has changed', async () => {
    const tab = await connected();
    await tab.edit({ settings: { ...tab.page.project!.settings, gridSortNewestFirst: false } });
    await pass(10_000);
    expect(relay().copies).toHaveLength(1);
  });

  it('once a day all the same, under the same revision', async () => {
    await connected();
    await pass(23 * HOUR);
    expect(relay().copies).toHaveLength(1);
    await pass(HOUR + 60_000);
    expect(relay().copies).toHaveLength(2);
    expect(relay().copies[1].revision).toBe(relay().copies[0].revision);
    expect(relay().copies[1].capturedAt > relay().copies[0].capturedAt).toBe(true);
  });

  it('a refused one asks at once whether the session is still there', async () => {
    const tab = await connected();
    await pass(5_000);
    world().fails = (what) => (what.startsWith('set anonymous') ? 'permission-denied' : undefined);
    await tab.edit({ name: 'A' });
    await pass(2_000); // the next heartbeat is 23 seconds away
    expect([tab.getAi().phase, record()]).toEqual(['none', null]);
  });

  it('one at a time: what changes during a send goes after it, as it is then', async () => {
    const tab = await connected();
    world().holds = (what) => what.includes('/snapshot/');
    await tab.edit({ name: 'A' });
    await pass(2_000);
    await tab.edit({ name: 'B' });
    await pass(2_000);
    await tab.edit({ name: 'C' });
    await pass(2_000);
    expect(world().writes.filter((w) => w.path.includes('/snapshot/'))).toHaveLength(1);
    world().release();
    await settle();
    expect(relay().copies.map((c) => c.paired.name)).toEqual(['Checkout', 'A', 'C']);
  });

  it('a failed send is tried again after 2, 5, 15 and then every 60 seconds, and the panel is told', async () => {
    const tab = await connected();
    const tries: number[] = [];
    world().fails = (what) => {
      if (!what.includes('/snapshot/')) return undefined;
      tries.push(Date.now());
      return 'unavailable';
    };
    await tab.edit({ name: 'A' });
    await pass(2_000);
    expect(tab.getAi().outOfDate).toBe(true);
    await pass(150_000);
    expect(tries.map((t) => (t - tries[0]) / 1000)).toEqual([0, 2, 7, 22, 82, 142]);
    world().fails = () => undefined;
    await pass(60_000);
    expect(relay().copy!.paired.name).toBe('A');
    expect(tab.getAi().outOfDate).toBe(false);
  });

  it('and at once when the browser is online again', async () => {
    const tab = await connected();
    goOffline();
    await tab.edit({ name: 'A' });
    await pass(100_000);
    expect(tab.getAi().outOfDate).toBe(true);
    goOnline();
    await settle();
    expect(relay().copy!.paired.name).toBe('A');
    expect(tab.getAi().outOfDate).toBe(false);
  });

  it('a server that does not answer is told to the panel after 10 seconds, and the write is not repeated', async () => {
    const tab = await connected();
    world().online = false;
    await tab.edit({ name: 'A' });
    await pass(11_000);
    expect(tab.getAi().outOfDate).toBe(false);
    await pass(200_000);
    expect(tab.getAi().outOfDate).toBe(true);
    expect(world().writes.filter((w) => w.path.includes('/snapshot/'))).toHaveLength(1);
    world().connect();
    await settle();
    expect([relay().copy!.paired.name, tab.getAi().outOfDate]).toEqual(['A', false]);
  });
});

describe('the assistant', () => {
  it('is connected for 90 seconds after it was last seen', async () => {
    const tab = await connected();
    expect(tab.getAi().assistant).toBe(false);
    relay().assistant(relay().id);
    expect(tab.getAi().assistant).toBe(true);
    await pass(60_000);
    expect(tab.getAi().assistant).toBe(true);
    await pass(60_000);
    expect(tab.getAi().assistant).toBe(false);
  });

  it('that uses the code is told of with the time, each time, and after a reload without one', async () => {
    const tab = await connected();
    expect(tab.getAi().codeUsed).toBeNull();
    relay().assistant(relay().id, { tokenHash: 'one' });
    expect(tab.getAi().codeUsed).toBe(Date.now());
    const first = Date.now();
    await pass(45_000);
    expect(tab.getAi().codeUsed).toBe(first);
    relay().assistant(relay().id, { tokenHash: 'two' });
    expect(tab.getAi().codeUsed).toBe(Date.now());
    expect((await reload(tab)).getAi().codeUsed).toBe('unknown');
  });

  it('a code is asked for only once the first copy has its answer', async () => {
    world().holds = (what) => what.includes('/snapshot/');
    const tab = await connected();
    let code: string | null = null;
    void tab.newPairingCode().then((c) => { code = c; });
    await pass(1_000);
    expect([code, relay().calls.length]).toEqual([null, 0]);
    world().release();
    await settle();
    expect(code).toMatch(/^amber-river/);
  });
});

describe('after a reload', () => {
  it('the session goes on, and the copy is sent at once', async () => {
    const tab = await connected();
    const { id } = relay();
    const again = await reload(tab);
    expect(again.getAi()).toMatchObject({ phase: 'here', paired: { sessionId: id, projectId: 'p1' } });
    expect(relay().copies).toHaveLength(2);
    expect(relay().teardowns()).toEqual([]);
  });

  it('also when the paired project is not the open one', async () => {
    const tab = await connected();
    await tab.open('p2');
    const again = await reload(tab);
    expect(again.getAi()).toMatchObject({ phase: 'here', paired: { projectId: 'p1' } });
    expect(relay().copy!.paired.open).toBe(false);
  });

  it('an account\'s waits until the account is known and its list is read', async () => {
    const tab = await signedIn();
    await tab.connect();
    const { id } = relay();
    let known = () => {};
    world().authReady = new Promise((resolve) => { known = resolve; });
    world().fails = (what) => (what.endsWith('list') ? 'unavailable' : undefined);
    const again = await reload(tab);
    expect([again.getSession().status, again.getAi().phase]).toEqual(['restoring', 'checking']);
    known();
    await pass(1_000);
    // The list could not be read: that proves nothing.
    expect([again.getSession().status, again.getAi().phase, relay().sessions()]).toEqual(['signedIn', 'checking', [id]]);
    world().fails = () => undefined;
    world().tell();
    await pass(16_000);
    expect(again.getAi().phase).toBe('here');
    // An account opens no project by itself at a page load.
    expect(relay().copy!.paired).toMatchObject({ name: 'Team', open: false });
    await again.open('team');
    expect(relay().copy!.paired.open).toBe(true);
  });

  it('a server that cannot be read is asked again', async () => {
    const tab = await connected();
    world().fails = (what) => (what.startsWith('get anonymous_sessions') ? 'unavailable' : undefined);
    const again = await reload(tab);
    expect(again.getAi().phase).toBe('checking');
    world().fails = () => undefined;
    await pass(15_000);
    expect(again.getAi().phase).toBe('here');
    expect(relay().teardowns()).toEqual([]);
  });

  it.each<[string, (id: string) => void]>([
    ['the session has another time of creation', (id) => { relay().session(id)!.createdAt.nanoseconds++; }],
    ['the session is past its expiry', (id) => { relay().session(id)!.expiresAt = { seconds: Date.now() / 1000 - 1, nanoseconds: 0 }; }],
    ['the server has no such session', (id) => { world().docs.delete(`anonymous_sessions/${id}`); }],
    ['the project was deleted', () => { localStorage.setItem('cfd-lab', JSON.stringify({ version: '0.28.0', activeProjectId: null, projectIds: ['p2'] })); }],
    ['the project was archived', () => { localStorage.setItem('spertcfd-project-prefs', JSON.stringify({ p1: { archived: true } })); }],
    ['the record is of a project in an account', () => { localStorage.setItem(RECORD, JSON.stringify({ ...record(), place: 'account:ana' })); }],
  ])('when %s it is ended on the server, never only skipped', async (_why, change) => {
    const tab = await connected();
    const { id } = relay();
    tab.close();
    change(id);
    const before = relay().asked.length;
    const again = await openTab({ beside: false });
    expect(relay().asked.slice(before).filter((a) => a.how !== 'delete')).toEqual([]); // no copy, not one heartbeat
    expect(again.getAi().phase).toBe('none');
    expect(record()).toBeNull();
    expect(relay().teardowns()).toEqual([id]);
    expect(relay().sessions()).toEqual([]);
  });

  it('when somebody else is signed in it is ended, and nothing of theirs is sent', async () => {
    const tab = await signedIn();
    await tab.connect();
    const { id } = relay();
    tab.close();
    putInAccount('ben', aProject('team', 'Ben\'s'), { members: { ben: 'owner', ana: 'editor' } });
    world().currentUser = person('ben');
    const before = relay().copies.length;
    const again = await openTab({ beside: false });
    expect(again.getSession().user!.uid).toBe('ben');
    expect(relay().teardowns()).toEqual([id]);
    expect(relay().copies).toHaveLength(before);
    expect(record()).toBeNull();
  });
});

describe('a start', () => {
  it('that the server refuses leaves nothing, and says so', async () => {
    world().fails = (what) => (what.startsWith('set anonymous_sessions') ? 'permission-denied' : undefined);
    const tab = await openTab();
    expect(await tab.connect()).toBe('failed');
    expect(tab.getAi()).toMatchObject({ phase: 'none', problem: 'failed', endingFailed: false });
    expect(record()).toBeNull();
    world().fails = () => undefined;
    expect(await tab.connect()).toBe('started'); // the lock was let go
    expect(tab.getAi().problem).toBeNull();
  });

  it('while offline says so at once', async () => {
    const tab = await openTab();
    goOffline();
    expect(await tab.connect()).toBe('failed');
    expect(tab.getAi().problem).toBe('offline');
    expect(world().writes.filter((w) => w.path.startsWith('anonymous'))).toEqual([]);
  });

  /** A start with a server that is silent for 10 seconds: the page has said that it did not work. */
  async function tooSlow(): Promise<Tab> {
    const tab = await openTab();
    world().online = false;
    const outcome = tab.startAi({ id: 'p1', name: 'Checkout' });
    await pass(9_999);
    expect(tab.getAi()).toMatchObject({ phase: 'starting', problem: null });
    await pass(1);
    expect(await outcome).toBe('stopped');
    expect(tab.getAi()).toMatchObject({ phase: 'none', problem: 'failed' });
    return tab;
  }
  const made = () => writes('set').map((a) => a.path.split('/')[1]);

  it.each([['', () => undefined], [', and cannot be read back', (what: string) => (what.startsWith('get anonymous') ? 'unavailable' : undefined)]])(
    'that takes over 10 seconds is over: a session that is made after that%s is ended, and no copy is ever sent', async (_how, fails) => {
      const tab = await tooSlow();
      await pass(15_000);
      relay().calls = [];
      world().fails = fails;
      world().connect();
      await pass(60_000);
      expect(made()).toHaveLength(1); // it did arrive
      expect(relay().teardowns()).toEqual(made());
      expect([relay().sessions(), relay().copies, record()]).toEqual([[], [], null]);
      expect(tab.getAi()).toMatchObject({ phase: 'none', problem: 'failed', endingFailed: false });
    });

  it('after one that took too long works, and only its session lives', async () => {
    const tab = await tooSlow();
    const outcome = tab.startAi({ id: 'p1', name: 'Checkout' });
    await pass(3_000);
    world().connect();
    expect(await outcome).toBe('started');
    await pass(60_000);
    const [first, second] = made();
    expect(relay().teardowns()).toContain(first);
    expect([relay().sessions(), record().id]).toEqual([[second], second]);
    expect(new Set(relay().asked.filter((a) => a.path.includes('/snapshot/')).map((a) => a.path.split('/')[1]))).toEqual(new Set([second]));
    expect(tab.getAi()).toMatchObject({ phase: 'here', problem: null });
  });

  it('that a sign-in overtakes is stopped, and what it made is ended', async () => {
    const tab = await openTab();
    accept();
    world().popup = () => person('ana');
    world().holds = (what) => what.startsWith('set anonymous_sessions');
    const outcome = tab.startAi({ id: 'p1', name: 'Checkout' });
    await settle();
    await tab.signIn('google');
    await settle();
    expect(await outcome).toBe('stopped');
    world().release();
    await settle();
    expect(relay().sessions()).toEqual([]);
    expect(relay().copies).toEqual([]);
    expect([record(), tab.getAi().phase, tab.getAi().endingFailed]).toEqual([null, 'none', false]);
  });

  it('with no room for the record in this browser fails', async () => {
    const tab = await openTab();
    const real = vi.mocked(Storage.prototype.setItem).getMockImplementation()!;
    vi.mocked(Storage.prototype.setItem).mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === RECORD) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, k, v);
    });
    expect(await tab.connect()).toBe('failed');
    await settle();
    expect(relay().sessions()).toEqual([]);
    expect(relay().copies).toEqual([]);
  });
});
