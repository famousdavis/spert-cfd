// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// Every ending of a session, everything that is not one, and what follows when the server cannot be reached (v0.28.0).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { person, settle, world } from '@/lib/account/__tests__/fake-suite';
import { aProject, accept, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';
import { deleteProject, renameHere } from './edits';
import { goOffline, goOnline, newRelay, relay } from './relay';
import { closeTabs, openTab, pass, type Tab } from './tabs';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib({}));
vi.mock('firebase/functions', async () => (await import('./relay')).functionsModule);

const RECORD = 'spertcfd-ai-session';
const notes = () => Object.keys(localStorage).filter((k) => k.startsWith('spertcfd-ai-ending:')).map((k) => k.split(':')[1]);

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

async function inBrowser(): Promise<Tab> {
  const tab = await openTab();
  expect(await tab.connect()).toBe('started');
  return tab;
}
/** Ana, signed in, connected to her project `team`. `shared`: it is Ben's, shared with her. */
async function inAccount({ shared = false } = {}): Promise<Tab> {
  accept();
  localStorage.setItem('spertcfd-acct:hint', '1');
  world().currentUser = person('ana');
  putInAccount('ana', aProject('team', 'Team'), shared ? { owner: 'ben', members: { ben: 'owner', ana: 'editor' } } : {});
  putInAccount('ana', aProject('other', 'Other'));
  const tab = await openTab();
  await tab.open('team');
  expect(await tab.connect()).toBe('started');
  return tab;
}
const change = (id: string, patch: (data: Record<string, unknown>) => Record<string, unknown> | null) => {
  const path = `spertcfd_projects/${id}`;
  const next = patch(world().docs.get(path)!);
  if (next) world().docs.set(path, next);
  else world().docs.delete(path);
  world().tell();
};
const archivedElsewhere = () => {
  world().docs.set('spertcfd_settings/ana', { projectPrefs: { team: { archived: true } } });
  world().tell();
};

describe('what ends it', () => {
  it.each<[string, () => Promise<Tab>, (tab: Tab) => unknown]>([
    ['Disconnect', inBrowser, (tab) => tab.endAi()],
    ['a sign-out by choice', inAccount, (tab) => tab.signOutByChoice()],
    ['a sign-out elsewhere', inAccount, () => world().report(null)],
    ['another person', inAccount, () => { putInAccount('ben', aProject('b1')); world().report(person('ben')); }],
    ['a sign-in', inBrowser, (tab) => { accept(); world().popup = () => person('ana'); return tab.signIn('google'); }],
    ['a sign-in in another tab', inBrowser, () => { accept(); world().report(person('ana')); }],
    ['the open project deleted', inBrowser, (tab) => tab.relist(() => deleteProject('p1'))],
    ['the project deleted while another is open', inBrowser, async (tab) => { await tab.open('p2'); await tab.relist(() => deleteProject('p1')); }],
    ['the project archived', inBrowser, (tab) => { tab.getSession().driver.setProjectPref('p1', 'archived', true); }],
    ['the project archived in another tab', inBrowser, () => localStorage.setItem('spertcfd-project-prefs', '{"p1":{"archived":true}}')],
    ['the account\'s project deleted on another device', inAccount, () => change('team', () => null)],
    ['the account\'s project archived here', inAccount, (tab) => { tab.getSession().driver.setProjectPref('team', 'archived', true); }],
    ['the account\'s project archived on another device', inAccount, archivedElsewhere],
    ['the account\'s project archived on another device while another is open', inAccount, async (tab) => { await tab.open('other'); archivedElsewhere(); }],
    ['leaving a project shared with the person', () => inAccount({ shared: true }), (tab) => tab.relist(() => tab.getSession().driver.leaveProject!('team'))],
    ['the project no longer shared', () => inAccount({ shared: true }), () => change('team', (d) => ({ ...d, members: { ben: 'owner' } }))],
    ['the server no longer having the session', inBrowser, () => { for (const id of relay().sessions()) world().docs.delete(`anonymous_sessions/${id}`); world().tell(); }],
    ['the server refusing it after 30 days', inBrowser, async () => { world().fails = (w) => (w.startsWith('set anonymous') ? 'permission-denied' : undefined); await pass(30_000); }],
  ])('%s', async (_what, begin, end) => {
    const tab = await begin();
    const { id } = relay();
    const ended = Promise.resolve(end(tab));
    await settle();
    await pass(2_000);
    await ended;
    await settle();
    expect(relay().teardowns()).toEqual([id]);
    expect(relay().sessions()).toEqual([]);
    expect(world().docs.has(`anonymous_sessions/${id}/snapshot/current`)).toBe(false);
    expect([localStorage.getItem(RECORD), notes(), tab.getAi().phase, tab.getAi().endingFailed]).toEqual([null, [], 'none', false]);
    const before = relay().asked.length;
    await pass(120_000);
    expect(relay().asked).toHaveLength(before);
  });

  it('Terms that are not accepted, for the person of the stored session', async () => {
    const tab = await inAccount();
    const { id } = relay();
    tab.close();
    localStorage.removeItem('spert_tos_accepted_version');
    world().docs.set('users/ana', { tosVersion: '01-01-2020' });
    const again = await openTab({ beside: false });
    await pass(1_000);
    expect(again.getSession().status).toBe('signedOut');
    expect(relay().teardowns()).toEqual([id]);
    expect(relay().sessions()).toEqual([]);
  });

  it('access revoked while the project is open, before the list has said so', async () => {
    const tab = await inAccount({ shared: true });
    window.dispatchEvent(new CustomEvent('spert:project-access-revoked', { detail: { id: 'other' } }));
    expect(tab.getAi().phase).toBe('here');
    window.dispatchEvent(new CustomEvent('spert:project-access-revoked', { detail: { id: 'team' } }));
    expect(tab.getAi().phase).toBe('none');
  });

  it('the copy goes even when the call does not', async () => {
    const tab = await inBrowser();
    const { id } = relay();
    relay().answers = 'no';
    await tab.endAi();
    expect(relay().copyOf(id)).toBeUndefined();
    expect(notes()).toEqual([id]);
  });
});

describe('what does not end it', () => {
  it.each<[string, () => Promise<Tab>, (tab: Tab) => unknown]>([
    ['opening another project', inBrowser, (tab) => tab.open('p2')],
    ['opening none', inBrowser, (tab) => tab.open(null)],
    ['renaming the project', inBrowser, (tab) => tab.relist(() => renameHere('p1', 'Payments'))],
    ['deleting another project', inBrowser, (tab) => tab.relist(() => deleteProject('p2'))],
    ['archiving another project', inBrowser, (tab) => { tab.getSession().driver.setProjectPref('p2', 'archived', true); }],
    ['colouring the project', inBrowser, (tab) => { tab.getSession().driver.setProjectPref('p1', 'color', 'teal'); }],
    ['an index that cannot be read', inBrowser, () => localStorage.setItem('cfd-lab', 'not JSON')],
    ['another project deleted in the account', inAccount, () => change('other', () => null)],
    ['the account out of reach', inAccount, async () => { goOffline(); await pass(60_000); }],
    ['the empty cache of an offline page, which answers that there is no session', inBrowser, () => {
      const [listener] = [...world().listeners].filter((l) => l.what.startsWith('get anonymous_sessions/'));
      listener.next({ exists: () => false, data: () => undefined, metadata: { fromCache: true, hasPendingWrites: false } });
    }],
    ['what the page still tells of the place it was in before', inAccount, (tab) => {
      const driver = { ...tab.getSession().driver };
      tab.feedAi({ driver, listRead: true, projects: [], prefs: { status: 'ready', prefs: {} }, activeId: null, project: null });
    }],
    ['a sign-in window that is closed', inBrowser, (tab) => { accept(); return tab.signIn('google'); }],
    ['auth reporting the same person again', inAccount, () => world().report(person('ana'))],
  ])('%s', async (_what, begin, act) => {
    const tab = await begin();
    const { id } = relay();
    await act(tab);
    await pass(5_000);
    expect(relay().teardowns()).toEqual([]);
    expect(relay().sessions()).toEqual([id]);
    expect(tab.getAi().phase).toBe('here');
  });
});

describe('a sign-out by choice', () => {
  /** The steps of the ending, as the server and auth saw them. */
  const steps = () => world().log.filter((l) => /teardown|terminate|signOut$/.test(l)).map((l) => l.split(' ')[0]);

  it('ends the connection first, then the account\'s session, then Firebase\'s', async () => {
    const tab = await inAccount();
    const { id } = relay();
    world().log = [];
    const out = tab.signOutByChoice();
    await settle();
    await out;
    expect(steps()).toEqual(['teardown', 'terminate', 'signOut']);
    expect(relay().asked.at(-1)).toMatchObject({ how: 'delete', path: `anonymous_sessions/${id}/snapshot/current` });
    expect(tab.getSession().status).toBe('signedOut');
  });

  it('waits 3 seconds at most for a server that never answers; the id stays noted', async () => {
    const tab = await inAccount();
    const { id } = relay();
    relay().answers = 'silent';
    const out = tab.signOutByChoice();
    await pass(2_900);
    expect(tab.getSession()).toMatchObject({ status: 'signedIn', signingOut: true });
    expect([notes(), localStorage.getItem(RECORD)]).toEqual([[id], null]);
    await pass(100);
    await out;
    expect(tab.getSession().status).toBe('signedOut');
    expect(notes()).toEqual([id]);
    expect(tab.getAi().endingFailed).toBe(false); // the first attempt still has no answer
    await pass(7_000);
    expect(tab.getAi().endingFailed).toBe(true);
  });

  it('also when Firestore answers nothing: the call goes all the same', async () => {
    const tab = await inAccount();
    const { id } = relay();
    world().holds = (what) => what.includes('/snapshot/');
    const out = tab.signOutByChoice();
    await pass(2_000);
    await out;
    expect(relay().teardowns()).toEqual([id]);
    expect(notes()).toEqual([]);
  });

  it('another ending during the wait does the rest, once', async () => {
    const tab = await inAccount();
    relay().answers = 'silent';
    world().log = [];
    const out = tab.signOutByChoice();
    await pass(1_000);
    world().report(null); // signed out in another tab
    await settle();
    expect(tab.getSession()).toMatchObject({ status: 'signedOut', notice: { kind: 'elsewhere' } });
    await pass(3_000);
    await out;
    expect(steps()).toEqual(['terminate']);
    expect(tab.getSession().notice).toMatchObject({ kind: 'elsewhere' });
  });

  it('the invitation is gone before the wait: another ending during it would leave it for the next person', async () => {
    const tab = await inAccount();
    sessionStorage.setItem('spert:pendingInviteToken', 'tok');
    relay().answers = 'silent';
    const out = tab.signOutByChoice();
    await pass(1_000);
    expect(tab.getSession().signingOut).toBe(true);
    world().report(null);
    await settle();
    await pass(3_000);
    await out;
    expect(tab.getSession()).toMatchObject({ status: 'signedOut', notice: { kind: 'elsewhere' } });
    expect(sessionStorage.getItem('spert:pendingInviteToken')).toBeNull();
  });

  // A person cannot edit then: the Account window is open and busy. This is about the driver.
  it('the driver still saves a change it is given during the wait, and the assistant is not sent it', async () => {
    const tab = await inAccount();
    relay().answers = 'silent';
    const before = relay().copies.length;
    const out = tab.signOutByChoice();
    await pass(500);
    await tab.edit({ name: 'Edited late' });
    await pass(3_000);
    await out;
    expect(world().docs.get('spertcfd_projects/team')!.name).toBe('Edited late');
    expect(relay().copies).toHaveLength(before);
  });

  it('a tab closed during the wait loses nothing: the next load ends the session', async () => {
    const tab = await inAccount();
    const { id } = relay();
    relay().answers = 'silent';
    void tab.signOutByChoice();
    await pass(1_000);
    tab.close();
    relay().answers = 'yes';
    const next = await openTab({ beside: false });
    await settle();
    expect(relay().sessions()).toEqual([]);
    expect(relay().teardowns()).toEqual([id, id]);
    expect([notes(), next.getAi().endingFailed]).toEqual([[], false]);
  });

  it('with no session waits for nothing', async () => {
    const tab = await inAccount();
    await tab.endAi();
    relay().answers = 'silent';
    relay().calls = [];
    const out = tab.signOutByChoice();
    await settle();
    await out;
    expect(tab.getSession().status).toBe('signedOut');
    expect(relay().calls).toEqual([]);
  });

  describe('with changes that have not reached the account', () => {
    async function asked(): Promise<Tab> {
      const tab = await inAccount();
      world().fails = (what) => (what.startsWith('set spertcfd_projects') ? 'unavailable' : undefined);
      await tab.edit({ name: 'Unsent' });
      void tab.signOutByChoice();
      await pass(6_000);
      expect(tab.getSession().question).not.toBeNull();
      return tab;
    }

    it('"Stay signed in" keeps the connection', async () => {
      const tab = await asked();
      expect(relay().teardowns()).toEqual([]);
      await tab.answerQuestion('stay');
      await pass(31_000);
      expect([tab.getAi().phase, relay().teardowns()]).toEqual(['here', []]);
    });

    it('an answer ends it once, however often it is pressed', async () => {
      const tab = await asked();
      relay().answers = 'silent';
      void tab.answerQuestion('keep');
      expect(tab.getSession()).toMatchObject({ question: null, signingOut: true });
      void tab.answerQuestion('keep');
      void tab.signOutByChoice();
      await pass(2_000);
      expect(tab.getSession().status).toBe('signedIn');
      await pass(1_000);
      expect(tab.getSession().status).toBe('signedOut');
      expect(relay().teardowns()).toHaveLength(1);
    });
  });
});

describe('when the server cannot be reached', () => {
  it('the id is noted before the first attempt, and the banner waits for its answer', async () => {
    const tab = await inBrowser();
    const { id } = relay();
    const other = await openTab();
    relay().answers = 'silent';
    // The tab could be closed at any moment from here: the note is there before anything is sent.
    world().refuses = (asked) => { if (asked.how === 'delete') expect(notes()).toEqual([id]); return undefined; };
    void tab.endAi();
    expect([notes(), relay().calls]).toEqual([[id], []]);
    await pass(9_000);
    expect([tab.getAi().endingFailed, other.getAi().endingFailed]).toEqual([false, false]);
    await pass(1_500);
    expect([tab.getAi().endingFailed, other.getAi().endingFailed]).toEqual([true, true]);
  });

  it('offline it has failed at once, and "online" tries again', async () => {
    const tab = await inBrowser();
    const { id } = relay();
    goOffline();
    await tab.endAi();
    expect(tab.getAi().endingFailed).toBe(true);
    expect(relay().teardowns()).toEqual([]);
    goOnline();
    await pass(2_000);
    expect(relay().teardowns()).toEqual([id]);
    expect([notes(), tab.getAi().endingFailed]).toEqual([[], false]);
  });

  it('a page load tries again, and "Try again" does', async () => {
    const tab = await inBrowser();
    const { id } = relay();
    relay().answers = 'no';
    await tab.endAi();
    tab.close();
    const next = await openTab({ beside: false });
    await pass(2_000);
    expect(relay().teardowns()).toEqual([id, id]);
    expect(next.getAi().endingFailed).toBe(true);
    relay().answers = 'yes';
    await next.retryEnding();
    expect([notes(), next.getAi().endingFailed]).toEqual([[], false]);
  });

  it('Dismiss hides the banner, and the retries go on', async () => {
    const tab = await inBrowser();
    const { id } = relay();
    goOffline();
    await tab.endAi();
    tab.dismissEnding();
    expect([tab.getAi().endingFailed, notes()]).toEqual([false, [id]]);
    goOnline();
    await pass(2_000);
    expect([relay().teardowns(), notes()]).toEqual([[id], []]);
  });

  describe('while the page stays open and online', () => {
    /** Answers when the calls went from now on, in seconds from the first. */
    function times(): () => number[] {
      const at: number[] = [];
      const real = relay().call;
      relay().call = (name, input) => { at.push(Date.now()); return real(name, input); };
      return () => at.map((t) => (t - at[0]) / 1000);
    }

    it('it is tried again after 30 seconds, 1 minute more, and then every 5 minutes, also after Dismiss, until it is done', async () => {
      const tab = await inBrowser();
      relay().answers = 'no';
      const at = times();
      await tab.endAi();
      tab.dismissEnding();
      await pass(700_000);
      expect(at()).toEqual([0, 30, 90, 390, 690]);
      expect(tab.getAi().endingFailed).toBe(false);
      relay().answers = 'yes';
      await pass(300_000);
      expect([relay().sessions(), notes()]).toEqual([[], []]);
      const { length } = at();
      await pass(3_600_000);
      expect(at()).toHaveLength(length);
    });

    it('a server that never answers has its 10 seconds each time, and no try overtakes another', async () => {
      const tab = await inBrowser();
      relay().answers = 'silent';
      const at = times();
      void tab.endAi();
      await pass(45_000);
      await tab.open('p2'); // the page changes during the second try: the third still counts from its end
      await pass(155_000);
      expect(at()).toEqual([0, 40, 110]);
      expect(tab.getAi().endingFailed).toBe(true);
    });

    it('after a sign-out elsewhere, which leaves the whole copy: gone with the first try that arrives', async () => {
      const tab = await inAccount();
      const { id } = relay();
      relay().answers = 'no';
      world().report(null);
      await settle();
      expect(tab.getSession().status).toBe('signedOut');
      expect(relay().copyOf(id)).toMatchObject({ paired: { open: true } });
      relay().answers = 'yes';
      await pass(29_000);
      expect(relay().copyOf(id)).toBeDefined();
      await pass(1_000);
      expect(relay().copyOf(id)).toBeUndefined();
      expect([relay().sessions(), notes(), tab.getAi().endingFailed]).toEqual([[], [], false]);
    });

    it.each<[string, (tab: Tab) => unknown]>([
      ['"Try again"', (tab) => tab.retryEnding()],
      ['"online"', () => goOnline()],
    ])('%s starts the times afresh', async (_what, act) => {
      const tab = await inBrowser();
      relay().answers = 'no';
      await tab.endAi();
      await pass(100_000); // the next try is 5 minutes away
      const at = times();
      await act(tab);
      await pass(100_000);
      expect(at()).toEqual([0, 30, 90]);
    });

    it('a second ending that succeeds does not stop the tries for the first', async () => {
      const tab = await inBrowser();
      const { id } = relay();
      relay().answers = 'no';
      await tab.endAi();
      expect(await tab.connect()).toBe('started');
      relay().answers = 'yes';
      await tab.endAi();
      expect(notes()).toEqual([id]);
      await pass(30_000);
      expect([relay().sessions(), notes()]).toEqual([[], []]);
    });

    it('the tab that failed closes: another one goes on, and a page that is gone tries nothing', async () => {
      const tab = await inBrowser();
      const other = await openTab();
      relay().answers = 'no';
      await tab.endAi();
      tab.close();
      relay().answers = 'yes';
      await pass(30_000);
      expect([relay().sessions(), other.getAi().endingFailed]).toEqual([[], false]);

      expect(await other.connect()).toBe('started');
      relay().answers = 'no';
      await other.endAi();
      other.close();
      const before = relay().calls.length;
      await pass(600_000);
      expect(relay().calls).toHaveLength(before);
    });
  });

  it('several sessions are each ended', async () => {
    const tab = await inBrowser();
    const ids = [relay().id];
    relay().answers = 'no';
    await tab.endAi();
    expect(await tab.connect()).toBe('started');
    ids.push(...relay().sessions().filter((id) => !ids.includes(id)));
    await tab.endAi();
    expect(notes().sort()).toEqual([...ids].sort());
    relay().answers = 'yes';
    await tab.retryEnding();
    expect([relay().sessions(), notes()]).toEqual([[], []]);
  });

  it('an answer that comes after the limit still counts', async () => {
    const tab = await inBrowser();
    let answer = () => {};
    const real = relay().call;
    relay().call = (name, input) => new Promise((resolve) => { answer = () => resolve(real(name, input)); });
    void tab.endAi();
    await pass(11_000);
    expect(tab.getAi().endingFailed).toBe(true);
    answer();
    await settle();
    expect([notes(), tab.getAi().endingFailed]).toEqual([[], false]);
  });
});
