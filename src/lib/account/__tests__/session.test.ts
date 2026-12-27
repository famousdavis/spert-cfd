// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION } from '@/lib/constants';
import { authModule, coded, firestore, newWorld, person, settle, world } from './fake-suite';
import { aProject, accept, everything, loadPage, putInAccount, putInBrowser, type PageLoad } from './page-load';

vi.mock('firebase/firestore', async () => (await import('./fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('./fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('./fake-suite')).firebaseLib());

const TERMS = '12-31-2026';
const OUTDATED = '10-26-2026';
const PROJECT = 'spertcfd_projects/a1';
const HINT = 'spertcfd-acct:hint';
const PENDING = 'spertcfd-acct:tosPending';
const ACCEPTED = 'spert_tos_accepted_version';
const account = (uid: string, name: string, id = `${uid[1] === '1' ? 'a' : 'b'}1`) => putInAccount(uid, aProject(id, name));
const holdsIn = () => Object.keys(everything()).filter((k) => k.startsWith('spertcfd-acct:unsent:'));

beforeEach(() => {
  newWorld();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  putInBrowser(aProject('b1', 'Browser one'));
  account('u1', 'One’s');
  account('u2', 'Two’s');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/** Signed in as `uid` in this page. */
async function signedIn(uid = 'u1'): Promise<PageLoad> {
  const page = await loadPage();
  accept();
  world().popup = () => person(uid);
  await page.signIn('google');
  await settle();
  return page;
}

/** Open the account's project and give it an edit; the account does not answer when `stuck`. */
async function edit(page: PageLoad, count = 9): Promise<void> {
  const driver = page.writeTarget();
  const from = (await driver.loadProject('a1'))!;
  driver.saveProject({ ...from, snapshots: [{ date: '2026-01-05', counts: { s1: count, s2: 1 } }] }, from).catch(() => {});
}
const stick = () => { world().holds = (what) => what === `set ${PROJECT}`; };
const countOf = () => world().docs.get(PROJECT)!.snapshots[0].counts.s1;

/** A sign-out by choice that cannot send what is unsent, up to its question. */
async function askedAtSignOut(page: PageLoad): Promise<void> {
  vi.useFakeTimers();
  void page.signOutByChoice();
  await vi.advanceTimersByTimeAsync(5_100);
  await settle();
}

describe('signing in here', () => {
  it('shows the account’s projects, and the dialog stays as it was [T1]', async () => {
    const page = await loadPage();
    expect(page.names()).toEqual(['Browser one']);
    accept();
    page.patchSession({ dialogOpen: true });
    world().popup = () => person('u1');
    await page.signIn('google');
    await settle();
    expect(page.getSession()).toMatchObject({ status: 'signedIn', dialogOpen: true, signingIn: null, gateOpen: true });
    expect(page.names()).toEqual(['One’s']);
    expect(localStorage.getItem(HINT)).toBe('1');
  });

  it('what the page began in one place and finishes in the other is dropped, in both', async () => {
    const page = await loadPage();
    const here = page.getSession().driver;
    const mine = (await here.loadProject('b1'))!;
    const before = localStorage.getItem('cfd-lab-project-b1');
    accept();
    world().popup = () => person('u1');
    await page.signIn('google');
    await settle();
    await here.saveProject({ ...mine, name: 'Late' }, mine);
    await here.createProject({ ...mine, id: 'late' });
    const there = page.getSession().driver;
    const theirs = (await there.loadProject('a1'))!;
    await page.signOutByChoice();
    await settle();
    await there.saveProject({ ...theirs, name: 'Late too' }, theirs);
    await there.createProject({ ...theirs, id: 'late' });
    await settle();
    expect(localStorage.getItem('cfd-lab-project-b1')).toBe(before);
    expect(localStorage.getItem('cfd-lab')).not.toContain('late');
    expect(world().projects().map((p) => p.name)).not.toContain('Late too');
    expect(world().docs.has('spertcfd_projects/late')).toBe(false);
  });

  it('a value being typed goes to this browser’s project first, and none of it to the account [T13]', async () => {
    const page = await loadPage();
    const driver = page.writeTarget();
    const from = (await driver.loadProject('b1'))!;
    document.body.innerHTML = '<input>';
    const cell = document.querySelector('input')!;
    const typed = () => { void page.writeTarget().saveProject({ ...from, name: 'Typed at the last moment' }, from); };
    cell.addEventListener('blur', typed);
    cell.focus();
    accept();
    world().popup = () => person('u1');
    await page.signIn('google');
    await settle();
    expect(localStorage.getItem('cfd-lab-project-b1')).toContain('Typed at the last moment');
    expect(world().log.filter((x) => x.includes('spertcfd_projects'))).toEqual([]);
    expect(page.names()).toEqual(['One’s']);
  });

  it('until the account’s list is read, nothing the page still holds is saved in either place', async () => {
    world().holds = (what) => what === 'list';
    const page = await signedIn();
    const from = aProject('b1', 'Browser one');
    const before = localStorage.getItem('cfd-lab-project-b1');
    expect(page.getSession()).toMatchObject({ status: 'signedIn', gateOpen: false });
    await page.writeTarget().saveProject({ ...from, name: 'Late' }, from);
    await page.writeTarget().createProject({ ...from, id: 'new' });
    world().release();
    await settle();
    expect(page.getSession().gateOpen).toBe(true);
    expect(localStorage.getItem('cfd-lab-project-b1')).toBe(before);
    expect(world().projects().map((p) => p.name)).toEqual(['One’s', 'Two’s']);
  });

  it('a list that cannot be read opens the page all the same', async () => {
    world().fails = (what) => (what === 'list' ? 'unavailable' : undefined);
    const page = await signedIn();
    expect(page.getSession().gateOpen).toBe(true);
  });

  it('profile writes that never answer delay nothing [T8]', async () => {
    world().holds = (what) => what.includes('_profiles');
    expect((await signedIn()).names()).toEqual(['One’s']);
  });

  it('a window that closes or fails takes the acceptance back, and says why', async () => {
    const page = await loadPage();
    accept();
    world().popup = () => 'auth/popup-blocked';
    await page.signIn('microsoft');
    expect(localStorage.getItem(ACCEPTED)).toBeNull();
    expect(page.getSession()).toMatchObject({
      status: 'signedOut', signingIn: null, signInFailure: { code: 'auth/popup-blocked', provider: 'microsoft' },
    });
  });

  it('a window still open when another tab signs the person in, and then closed: nothing failed, nothing is taken back', async () => {
    const page = await loadPage();
    accept();
    let close = (_: Error) => {};
    vi.mocked(authModule.signInWithPopup).mockImplementationOnce(() => new Promise((_, reject) => { close = reject; }));
    const here = page.signIn('microsoft');
    world().report(person('u1'));
    await settle();
    expect(page.getSession()).toMatchObject({ status: 'signedIn', signingIn: 'microsoft' });
    close(coded('auth/popup-closed-by-user'));
    await here;
    expect(page.getSession()).toMatchObject({ status: 'signedIn', signingIn: null, signInFailure: null });
    expect(localStorage.getItem(ACCEPTED)).toBe(TERMS);
    expect(page.names()).toEqual(['One’s']);
  });
});

describe('the Terms', () => {
  it('agreed to in this page: the record is written after the settle, whatever another tab did to the acceptance', async () => {
    world().windowOpened = () => localStorage.removeItem(ACCEPTED);
    const page = await signedIn();
    expect(page.getSession().status).toBe('signedIn');
    expect(localStorage.getItem(ACCEPTED)).toBe(TERMS);
    expect(world().docs.get('users/u1')).toEqual({
      acceptedAt: 'server time', tosVersion: TERMS, privacyPolicyVersion: TERMS, appId: 'spert-cfd', authProvider: 'google.com',
    });
  });

  it('agreed to, and this browser has no room to note it: signed in all the same', async () => {
    const real = Storage.prototype.setItem;
    const page = await loadPage();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (k === ACCEPTED) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, k, v);
    });
    world().popup = () => person('u1');
    await page.signIn('google');
    await settle();
    expect(page.getSession().status).toBe('signedIn');
    expect(world().docs.get('users/u1')!.tosVersion).toBe(TERMS);
  });

  it('a record another SPERT app made keeps its app', async () => {
    world().docs.set('users/u1', { tosVersion: OUTDATED, appId: 'ganttapp' });
    await signedIn();
    expect(world().docs.get('users/u1')).toMatchObject({ tosVersion: TERMS, appId: 'ganttapp' });
  });

  it('a record that cannot be written keeps the person signed in, says so, and is written at the next load', async () => {
    world().fails = (what) => (what === 'set users/u1' ? 'permission-denied' : undefined);
    const page = await signedIn();
    expect(page.getSession()).toMatchObject({ status: 'signedIn', signInFailure: { code: 'spert/setup-failed' } });
    expect(JSON.parse(localStorage.getItem(PENDING)!)).toEqual({ uid: 'u1', version: TERMS });
    world().fails = () => undefined;
    await loadPage();
    expect(world().docs.get('users/u1')!.tosVersion).toBe(TERMS);
    expect(localStorage.getItem(PENDING)).toBeNull();
  });

  it('the page goes before the record is answered: the next load is let through and writes it, once', async () => {
    world().holds = (what) => what === 'set users/u1';
    await signedIn();
    expect(world().docs.has('users/u1')).toBe(false);
    expect(JSON.parse(localStorage.getItem(PENDING)!)).toEqual({ uid: 'u1', version: TERMS });
    localStorage.removeItem(ACCEPTED); // another tab, or another SPERT app in this browser
    world().closePage();
    world().holds = () => false;
    const next = await loadPage();
    expect(next.getSession()).toMatchObject({ status: 'signedIn', notice: null });
    expect(world().docs.get('users/u1')!.tosVersion).toBe(TERMS);
    expect(localStorage.getItem(PENDING)).toBeNull();
    await loadPage();
    expect(world().log.filter((x) => x === 'set users/u1')).toHaveLength(1);
  });

  it.each([['an acceptance of another version', OUTDATED], ['no acceptance', null]])('restored with %s: the account’s record decides', async (_what, stored) => {
    localStorage.setItem(HINT, '1');
    if (stored) localStorage.setItem(ACCEPTED, stored);
    world().currentUser = person('u1');
    world().docs.set('users/u1', { tosVersion: TERMS });
    const page = await loadPage();
    expect(page.getSession().status).toBe('signedIn');
    expect(localStorage.getItem(ACCEPTED)).toBe(TERMS);
  });

  it.each([['outdated', { tosVersion: OUTDATED }], ['missing', undefined]])('an account whose record is %s: signed out, told why, the invitation kept [T6, 9.2]', async (_what, record) => {
    localStorage.setItem(HINT, '1');
    sessionStorage.setItem('spert:pendingInviteToken', 'tok');
    world().currentUser = person('u1');
    if (record) world().docs.set('users/u1', record);
    const page = await loadPage();
    expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: { kind: 'terms', kept: false, lost: false } });
    expect(world().currentUser).toBeNull();
    expect(sessionStorage.getItem('spert:pendingInviteToken')).toBe('tok');
    expect(page.names()).toEqual(['Browser one']);
    expect([...page.seen.everShown]).toEqual(['Browser one']);
  });

  // Literal on purpose: the edition of the Terms this release asks for, and the one before it.
  it.each([['10-26-2026', 'signedOut', 'terms'], ['12-31-2026', 'signedIn', undefined]])('accepted on %s, here and in the account: restored as %s', async (version, status, notice) => {
    localStorage.setItem(HINT, '1');
    localStorage.setItem(ACCEPTED, version);
    world().docs.set('users/u1', { tosVersion: version });
    world().currentUser = person('u1');
    const page = await loadPage();
    expect([page.getSession().status, page.getSession().notice?.kind]).toEqual([status, notice]);
  });

  it.each([['no acceptance', null], ['an acceptance of another version', OUTDATED]])('an account that cannot be read lets the person through and records nothing, here or there: with %s', async (_what, stored) => {
    localStorage.setItem(HINT, '1');
    if (stored) localStorage.setItem(ACCEPTED, stored);
    world().currentUser = person('u1');
    let reads = 0; // only the check's read fails: a record written after it would arrive
    world().fails = (what) => (what === 'get users/u1' && ++reads === 1 ? 'unavailable' : undefined);
    expect((await loadPage()).getSession().status).toBe('signedIn');
    expect(reads).toBe(1);
    expect(localStorage.getItem(ACCEPTED)).toBe(stored);
    expect(world().docs.has('users/u1')).toBe(false);
  });

  it('a record the release before still owed belongs to the first person checked, and to nobody after', async () => {
    localStorage.setItem(ACCEPTED, TERMS);
    localStorage.setItem('spert_tos_write_pending', 'true');
    world().currentUser = person('u1');
    await loadPage();
    expect(world().docs.get('users/u1')!.tosVersion).toBe(TERMS);
    expect(localStorage.getItem(PENDING)).toBeNull();
  });

  describe('that record, noted before the Terms changed', () => {
    const noteOld = () => {
      localStorage.setItem(PENDING, '*'); // it names no version
      localStorage.setItem(ACCEPTED, OUTDATED);
    };

    it.each([['outdated', { tosVersion: OUTDATED }], ['missing', undefined]])('is no acceptance of the new ones: asked, and nothing written over a record that is %s', async (_what, record) => {
      localStorage.setItem('spertcfd-acct:boot', '1');
      localStorage.setItem(HINT, '1');
      noteOld();
      world().currentUser = person('u1');
      if (record) world().docs.set('users/u1', record);
      const page = await loadPage();
      expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: { kind: 'terms' } });
      expect(world().currentUser).toBeNull();
      expect(world().docs.get('users/u1')).toEqual(record);
      expect(localStorage.getItem(PENDING)).toBeNull();
    });

    it('does not stop a person who has just agreed to the new ones, and theirs is recorded', async () => {
      world().docs.set('users/u1', { tosVersion: OUTDATED });
      world().windowOpened = noteOld;
      const page = await signedIn();
      expect(page.getSession()).toMatchObject({ status: 'signedIn', notice: null });
      expect(world().docs.get('users/u1')!.tosVersion).toBe(TERMS);
      expect(localStorage.getItem(ACCEPTED)).toBe(TERMS);
      expect(localStorage.getItem(PENDING)).toBeNull();
    });
  });
});

describe('restoring', () => {
  beforeEach(() => {
    localStorage.setItem(HINT, '1');
    accept();
  });

  it('shows neither place until auth answers, then the account’s, with no notice [T8]', async () => {
    let answer = () => {};
    world().authReady = new Promise((resolve) => { answer = resolve; });
    world().currentUser = person('u1');
    const page = await loadPage();
    expect(page.getSession().status).toBe('restoring');
    expect([...page.seen.everShown]).toEqual([]);
    answer();
    await settle();
    expect([...page.seen.everShown]).toEqual(['One’s']);
    expect(page.getSession().notice).toBeNull();
  });

  it('nobody there after all: this browser’s projects, and no notice [T6]', async () => {
    const page = await loadPage();
    expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: null, announcement: '' });
    expect(page.names()).toEqual(['Browser one']);
    expect(localStorage.getItem(HINT)).toBeNull();
    expect(localStorage.getItem(ACCEPTED)).toBeNull();
  });

  describe('auth does not answer', () => {
    let answer = () => {};
    async function waiting(): Promise<PageLoad> {
      world().authReady = new Promise((resolve) => { answer = resolve; });
      vi.useFakeTimers();
      return loadPage();
    }
    it('8 s, then the question; "Try again" gives it 8 s more', async () => {
      const page = await waiting();
      await vi.advanceTimersByTimeAsync(7_900);
      expect(page.getSession().restoreTimedOut).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect(page.getSession().restoreTimedOut).toBe(true);
      page.retryRestore();
      expect(page.getSession().restoreTimedOut).toBe(false);
      await vi.advanceTimersByTimeAsync(8_100);
      expect(page.getSession().restoreTimedOut).toBe(true);
    });

    it('"Continue" with somebody there signs them out by choice, and keeps the invitation [T6]', async () => {
      sessionStorage.setItem('spert:pendingInviteToken', 'tok');
      world().currentUser = person('u1');
      const page = await waiting();
      await vi.advanceTimersByTimeAsync(8_100);
      void page.continueWithoutSigningIn();
      await settle();
      expect(page.getSession()).toMatchObject({ status: 'restoring', restoreTimedOut: false });
      answer();
      await settle();
      expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: null, announcement: expect.stringContaining('Signed out.') });
      expect(world().currentUser).toBeNull();
      expect(sessionStorage.getItem('spert:pendingInviteToken')).toBe('tok');
      expect([...page.seen.everShown]).toEqual(['Browser one']);
    });

    it('"Continue" with nobody there says nothing', async () => {
      const page = await waiting();
      await vi.advanceTimersByTimeAsync(8_100);
      void page.continueWithoutSigningIn();
      answer();
      await settle();
      expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: null, announcement: '' });
      expect(world().log).not.toContain('signOut');
    });
  });
});

describe('a sign-out by choice', () => {
  it('nothing unsent: at once, everything of the session gone, and `signOut` last', async () => {
    const page = await signedIn();
    sessionStorage.setItem('spert:pendingInviteToken', 'tok');
    page.patchSession({ dialogOpen: true });
    await page.signOutByChoice();
    await settle();
    expect(page.getSession()).toMatchObject({
      status: 'signedOut', user: null, dialogOpen: false, notice: null, question: null, signingOut: false,
      announcement: 'Signed out. Showing the projects saved in this browser.',
    });
    expect(page.names()).toEqual(['Browser one']);
    for (const key of [HINT, ACCEPTED, PENDING]) expect(localStorage.getItem(key)).toBeNull();
    expect(sessionStorage.getItem('spert:pendingInviteToken')).toBeNull();
    expect(world().log.slice(-3)).toEqual(['terminate', 'signOut', 'signOut resolved']);
  });

  it('Firebase says null before `signOut` resolves: nothing after `signOut` begins touches a store', async () => {
    const page = await signedIn();
    const touched: string[] = [];
    const real = { set: Storage.prototype.setItem, remove: Storage.prototype.removeItem };
    const note = (key: string) => { if (world().log.includes('signOut')) touched.push(key); };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) { note(k); real.set.call(this, k, v); });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, k) { note(k); real.remove.call(this, k); });
    const before = page.seen.resets;
    await page.signOutByChoice();
    await settle();
    expect(world().log).toContain('signOut resolved');
    expect(touched).toEqual([]);
    expect(page.seen.resets).toBe(before + 1);
    expect(page.getSession().notice).toBeNull();
  });

  it('what is unsent is sent first', async () => {
    const page = await signedIn();
    await edit(page);
    await page.signOutByChoice();
    expect(countOf()).toBe(9);
    expect(page.getSession().question).toBeNull();
    expect(holdsIn()).toEqual([]);
  });

  it('it does not get there in 5 s: the question', async () => {
    const page = await signedIn();
    stick();
    await edit(page);
    await askedAtSignOut(page);
    expect(page.getSession()).toMatchObject({ status: 'signedIn', signingOut: false, question: { canKeep: true, lost: false } });
    expect(holdsIn()).toEqual([]);
  });

  it('"Stay signed in", then an edit: it reaches the account [Z6]', async () => {
    const page = await signedIn();
    stick();
    await edit(page, 9);
    await askedAtSignOut(page);
    await page.answerQuestion('stay');
    expect(page.getSession()).toMatchObject({ status: 'signedIn', question: null });
    await edit(page, 11);
    world().release();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(countOf()).toBe(11);
    expect(holdsIn()).toEqual([]);
  });

  it('"Keep them": one hold, whole; no notice; and this account alone is offered it, once ticked a new project [T14]', async () => {
    const page = await signedIn();
    stick();
    await edit(page);
    await askedAtSignOut(page);
    await page.answerQuestion('keep');
    await settle();
    vi.useRealTimers();
    expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: null });
    expect(page.names()).toEqual(['Browser one']);
    const [key] = holdsIn();
    const hold = JSON.parse(localStorage.getItem(key)!);
    expect(hold.project.snapshots[0].counts.s1).toBe(9);
    for (const field of ['owner', 'members', 'schemaVersion', '_originRef']) expect(hold.project).not.toHaveProperty(field);
    expect(countOf()).toBe(3);

    world().release();
    const two = await signedIn('u2');
    expect(two.getSession().candidates.map((c) => c.kind)).toEqual(['browser']);
    await two.signOutByChoice();
    const again = await signedIn('u1');
    expect(again.getSession().offer).toMatchObject({ open: true, firstVisit: false });
    expect(countOf()).toBe(3);
    const held = again.getSession().candidates.find((c) => c.kind === 'held')!;
    await again.moveTicked([held.id]);
    await again.closeResult(false);
    expect(countOf()).toBe(3);
    const copy = world().projects().find((p) => p.name === 'One’s' && p.id !== 'a1')!;
    expect(copy).toMatchObject({ owner: 'u1', members: { u1: 'owner' } });
    expect(copy.snapshots[0].counts.s1).toBe(9);
    expect(holdsIn()).toEqual([]);
  });

  it('"Sign out anyway": no hold, no notice', async () => {
    const page = await signedIn();
    stick();
    await edit(page);
    await askedAtSignOut(page);
    await page.answerQuestion('anyway');
    await settle();
    expect(holdsIn()).toEqual([]);
    expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: null });
  });

  it('this browser refuses the hold: the lost line afterwards', async () => {
    const page = await signedIn();
    stick();
    await edit(page);
    await askedAtSignOut(page);
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (k.includes(':unsent:')) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, k, v);
    });
    await page.answerQuestion('keep');
    await settle();
    expect(page.getSession().notice).toEqual({ kind: 'choice', kept: false, lost: true });
  });

  describe('a colour the account has not answered: nothing can keep it', () => {
    beforeEach(() => { world().holds = (what) => what === 'set spertcfd_settings/u1'; });
    async function colour(page: PageLoad): Promise<void> {
      expect(page.writeTarget().setProjectPref('a1', 'color', 'teal')).toBeNull();
    }

    it('alone: the lost line in the question, no "Keep them", and nothing said afterwards', async () => {
      const page = await signedIn();
      await settle();
      await colour(page);
      await askedAtSignOut(page);
      expect(page.getSession().question).toEqual({ canKeep: false, lost: true });
      await page.answerQuestion('anyway');
      await settle();
      expect(page.getSession().notice).toBeNull();
    });

    it('beside a project that can be kept: both in the question, the hold written, and nothing said afterwards', async () => {
      const page = await signedIn();
      await colour(page);
      world().holds = (what) => what === 'set spertcfd_settings/u1' || what === `set ${PROJECT}`;
      await edit(page);
      await askedAtSignOut(page);
      expect(page.getSession().question).toEqual({ canKeep: true, lost: true });
      await page.answerQuestion('keep');
      await settle();
      expect(holdsIn()).toHaveLength(1);
      expect(page.getSession().notice).toBeNull();
    });
  });

  it('signed out in another tab while it sends: the ending of that kind, the work held', async () => {
    const page = await signedIn();
    stick();
    await edit(page);
    vi.useFakeTimers();
    void page.signOutByChoice();
    await vi.advanceTimersByTimeAsync(1_000);
    world().report(null);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(page.getSession()).toMatchObject({ status: 'signedOut', question: null, signingOut: false, notice: { kind: 'elsewhere', kept: true, lost: false } });
    expect(holdsIn()).toHaveLength(1);
    expect(world().log).not.toContain('signOut');
  });

  it('signed out in another tab while the question stands: it closes, the work held', async () => {
    const page = await signedIn();
    stick();
    await edit(page);
    await askedAtSignOut(page);
    world().report(null);
    await settle();
    expect(page.getSession()).toMatchObject({ status: 'signedOut', question: null, notice: { kind: 'elsewhere', kept: true } });
    await page.answerQuestion('anyway');
    expect(holdsIn()).toHaveLength(1);
  });

  it('"Sign out anyway" was chosen, then the other tab’s null: nothing is held', async () => {
    const page = await signedIn();
    stick();
    await edit(page);
    await askedAtSignOut(page);
    void page.answerQuestion('anyway');
    world().report(null);
    await settle();
    expect(holdsIn()).toEqual([]);
    expect(page.getSession().notice).toBeNull();
  });
});

describe('`terminate()` never settles', () => {
  /** A save is out and unanswered, so ending the instance does not settle: the fake's own rule, checked here. */
  async function out(): Promise<PageLoad> {
    const page = await signedIn();
    stick();
    await edit(page);
    await new Promise((r) => { setTimeout(r, 300); });
    firestore.terminate.mockClear();
    return page;
  }
  async function neverSettled(): Promise<void> {
    expect(firestore.terminate).toHaveBeenCalledTimes(1);
    const how = await Promise.race([firestore.terminate.mock.results[0].value.then(() => 'settled'), settle().then(() => 'not')]);
    expect(how).toBe('not');
  }

  it('a sign-out by choice still finishes', async () => {
    const page = await out();
    await askedAtSignOut(page);
    await page.answerQuestion('keep');
    await neverSettled();
    expect(page.getSession().status).toBe('signedOut');
    expect(world().log).toContain('signOut resolved');
    expect(holdsIn()).toHaveLength(1);
  });

  it('one from elsewhere still finishes, and the next person can sign in and read', async () => {
    const page = await out();
    world().report(null);
    await settle();
    await neverSettled();
    expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: { kind: 'elsewhere', kept: true } });
    accept();
    world().popup = () => person('u2');
    await page.signIn('google');
    await settle();
    expect(page.names()).toEqual(['Two’s']);
  });

  it('a change of person still finishes', async () => {
    const page = await out();
    world().report(person('u2'));
    await settle();
    await neverSettled();
    expect(page.names()).toEqual(['Two’s']);
  });

  it('a Terms sign-out still finishes', async () => {
    const page = await out();
    localStorage.setItem(ACCEPTED, OUTDATED);
    world().report(person('u2'));
    await settle();
    expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: { kind: 'terms' } });
    expect(world().log).toContain('signOut resolved');
  });
});

it('the driver has stopped before its instance ends: no timer of it calls an ended one', async () => {
  const page = await signedIn();
  await edit(page); // its 200 ms pause has not passed
  const { driver } = page.getSession();
  let unsentAtTheEnd: boolean | undefined;
  firestore.terminate.mockImplementationOnce((db) => {
    unsentAtTheEnd = driver.isUnsent!();
    db.dead = true;
    return new Promise<void>(() => {});
  });
  const failed: unknown[] = [];
  const note = (err: unknown) => failed.push(err);
  process.on('unhandledRejection', note);
  world().report(null);
  await settle();
  await new Promise((r) => { setTimeout(r, 400); });
  process.off('unhandledRejection', note);
  expect(unsentAtTheEnd).toBe(false);
  expect(failed).toEqual([]);
  expect(vi.mocked(console.error).mock.calls).toEqual([]);
  expect(holdsIn()).toHaveLength(1);
});

describe('signed out elsewhere [9.3]', () => {
  it('nothing unsent: the notice alone, the invitation kept, and no second `signOut`', async () => {
    const page = await signedIn();
    sessionStorage.setItem('spert:pendingInviteToken', 'tok');
    world().report(null);
    await settle();
    expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: { kind: 'elsewhere', kept: false, lost: false }, announcement: '' });
    expect(world().log).not.toContain('signOut');
    expect(sessionStorage.getItem('spert:pendingInviteToken')).toBe('tok');
    expect(page.names()).toEqual(['Browser one']);
    world().report(null); // Firebase may say it twice
    await settle();
    expect(page.getSession().notice).not.toBeNull();
  });

  it('an unanswered colour is lost, and said', async () => {
    const page = await signedIn();
    world().holds = (what) => what === 'set spertcfd_settings/u1';
    page.writeTarget().setProjectPref('a1', 'color', 'teal');
    world().report(null);
    await settle();
    expect(page.getSession().notice).toEqual({ kind: 'elsewhere', kept: false, lost: true });
  });

  it('unsent work this browser has no room to keep is lost, and said', async () => {
    const page = await signedIn();
    stick();
    await edit(page);
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
      if (k.includes(':unsent:')) throw new DOMException('full', 'QuotaExceededError');
      real.call(this, k, v);
    });
    world().report(null);
    await settle();
    expect(holdsIn()).toEqual([]);
    expect(page.getSession().notice).toEqual({ kind: 'elsewhere', kept: false, lost: true });
  });

  it('a value being typed is in the hold', async () => {
    const page = await signedIn();
    stick();
    const from = (await page.writeTarget().loadProject('a1'))!;
    document.body.innerHTML = '<input>';
    const cell = document.querySelector('input')!;
    cell.addEventListener('blur', () => { page.writeTarget().saveProject({ ...from, name: 'Typed' }, from).catch(() => {}); });
    cell.focus();
    world().report(null);
    await settle();
    expect(JSON.parse(localStorage.getItem(holdsIn()[0])!).name).toBe('Typed');
  });
});

describe('another person, with no sign-out between [9.4]', () => {
  it('the first one’s work is held for them, the second’s hint and acceptance stay, and nothing is said', async () => {
    const page = await signedIn();
    stick();
    await edit(page);
    sessionStorage.setItem('spert:pendingInviteToken', 'tok');
    world().docs.set('users/u2', { tosVersion: TERMS });
    world().holds = (what) => what === `set ${PROJECT}` || what === 'get users/u2';
    localStorage.removeItem(ACCEPTED);
    page.seen.everShown.clear();
    world().report(person('u2'));
    await settle();
    expect(page.getSession()).toMatchObject({ status: 'restoring', user: null, notice: null });
    expect(page.names()).toEqual([]);
    expect(localStorage.getItem(HINT)).toBe('1');
    expect(sessionStorage.getItem('spert:pendingInviteToken')).toBeNull();
    world().release();
    await settle();
    expect(page.getSession()).toMatchObject({ status: 'signedIn', notice: null, announcement: '' });
    expect(page.names()).toEqual(['Two’s']);
    expect(world().currentUser!.uid).toBe('u2');
    expect(holdsIn()[0]).toContain(':unsent:u1:');
    expect(page.getSession().candidates.some((c) => c.kind === 'held')).toBe(false);
    expect([...page.seen.everShown]).toEqual(['Two’s']);
    expect(countOf()).toBe(3);
  });

  it.each([['the first person’s', 'u1', null], ['the second person’s', 'u2', 'u2']])('an owed Terms record that is %s', async (_whose, uid, left) => {
    const page = await signedIn();
    localStorage.setItem(PENDING, JSON.stringify({ uid, version: TERMS }));
    world().fails = (what) => (what.startsWith('set users/') ? 'unavailable' : undefined);
    world().report(person('u2'));
    await settle();
    expect(page.getSession().status).toBe('signedIn');
    expect(JSON.parse(localStorage.getItem(PENDING) ?? 'null')?.uid ?? null).toBe(left);
    expect(localStorage.getItem(ACCEPTED)).toBe(TERMS);
  });

  it('the first instance has ended before the second person’s first read', async () => {
    const page = await signedIn();
    const order: string[] = [];
    localStorage.removeItem(ACCEPTED);
    world().fails = (what) => { if (what === 'get users/u2') order.push(world().log.at(-1)!); return undefined; };
    world().docs.set('users/u2', { tosVersion: TERMS });
    world().report(person('u2'));
    await settle();
    expect(order).toEqual(['terminate']);
    expect(page.names()).toEqual(['Two’s']);
  });
});

describe('a step of a session that is over never settles later', () => {
  it('the Terms read of a sign-in the person gave up on', async () => {
    localStorage.setItem(HINT, '1');
    world().currentUser = person('u1');
    world().docs.set('users/u1', { tosVersion: TERMS });
    world().holds = (what) => what === 'get users/u1';
    vi.useFakeTimers();
    const page = await loadPage();
    await vi.advanceTimersByTimeAsync(8_100);
    void page.continueWithoutSigningIn();
    await settle();
    expect(page.getSession().status).toBe('signedOut');
    world().release();
    await settle();
    expect(page.getSession().status).toBe('signedOut');
    expect(localStorage.getItem(HINT)).toBeNull();
    expect(localStorage.getItem(ACCEPTED)).toBeNull();
    expect(page.names()).toEqual(['Browser one']);
  });

  it('the acceptance record’s answer', async () => {
    world().holds = (what) => what === 'set users/u1';
    const page = await signedIn();
    world().fails = (what) => (what === 'set users/u1' ? 'permission-denied' : undefined);
    const waiting = world().writes.find((x) => x.path === 'users/u1')!;
    world().report(null);
    await settle();
    waiting.reject(new Error('late'));
    await settle();
    expect(localStorage.getItem(PENDING)).toBeNull();
    expect(page.getSession().signInFailure).toBeNull();
  });

  it('the account’s list, of the person before', async () => {
    const page = await signedIn();
    const { driver } = page.getSession();
    world().docs.set('users/u2', { tosVersion: TERMS });
    world().report(person('u2'));
    world().holds = (what) => what === 'list';
    await settle();
    page.accountListSettled(driver, true);
    expect(page.getSession()).toMatchObject({ status: 'signedIn', gateOpen: false });
    world().release();
    await settle();
    expect(page.getSession().gateOpen).toBe(true);
  });

  it('what a sign-in had to look at behind another tab: it opens no offer for the next person', async () => {
    const page = await loadPage();
    let free = () => {};
    void navigator.locks.request('spertcfd-acct:u1', () => new Promise<void>((resolve) => { free = resolve; }));
    const from = (await page.writeTarget().loadProject('b1'))!;
    await page.writeTarget().saveProject({ ...from, name: 'Edited signed out' }, from);
    accept();
    world().popup = () => person('u1');
    await page.signIn('google');
    await settle();
    expect(page.getSession()).toMatchObject({ status: 'signedIn', offer: { open: false } }); // it waits
    world().report(person('u2'));
    await settle();
    expect(page.getSession().candidates.map((c) => c.name)).toEqual(['Edited signed out']);
    free();
    await settle();
    expect(page.getSession()).toMatchObject({ user: { uid: 'u2' }, offer: { open: false } });
  });

  it('the account’s list', async () => {
    world().holds = (what) => what === 'list';
    const page = await signedIn();
    const { driver } = page.getSession();
    world().report(null);
    await settle();
    page.accountListSettled(driver, true);
    await settle();
    expect(page.getSession()).toMatchObject({ status: 'signedOut', candidates: [], gateOpen: true });
    expect(page.names()).toEqual(['Browser one']);
  });
});

it('no notice outlives its session: a cloud-load notice, dismissed or up, W-3, and how it ended', async () => {
  const page = await signedIn();
  const { noteCloudSetAside, getCloudSetAsideProjects, dismissCloudSetAsideNotices } = await import('@/lib/cloud-load-notices');
  noteCloudSetAside('a1', 'project-name');
  page.patchSession({ saveLost: true });
  expect(getCloudSetAsideProjects()).toEqual(['a1']);
  world().report(null);
  await settle();
  expect(getCloudSetAsideProjects()).toEqual([]);
  expect(page.getSession()).toMatchObject({ saveLost: false, notice: { kind: 'elsewhere' } });

  accept();
  world().popup = () => person('u2');
  await page.signIn('google');
  await settle();
  expect(page.getSession()).toMatchObject({ saveLost: false, notice: null });
  noteCloudSetAside('a1', 'project-name');
  dismissCloudSetAsideNotices();
  world().report(person('u1'));
  await settle();
  noteCloudSetAside('a1', 'project-name');
  expect(getCloudSetAsideProjects()).toEqual(['a1']);
});

it('a save refused for good is said once, and a driver whose session ended says nothing', async () => {
  const page = await signedIn();
  world().fails = (what) => (what === `set ${PROJECT}` ? 'permission-denied' : undefined);
  await edit(page);
  await new Promise((r) => { setTimeout(r, 300); });
  await settle();
  expect(page.getSession().saveLost).toBe(true);
});

it("projects of the release before, through a sign-in and a sign-out: only the app's own version stamp changes [T2]", async () => {
  localStorage.clear();
  putInBrowser(aProject('b1', 'Browser one', { _version: '0.26.1' }), aProject('b2', 'Browser two', { _version: '0.26.1' }));
  localStorage.setItem('cfd-lab', JSON.stringify({ ...JSON.parse(localStorage.getItem('cfd-lab')!), version: '0.26.1' }));
  const own = () => Object.entries(everything()).filter(([k]) => k.startsWith('cfd-lab'));
  const before = own();
  const page = await signedIn();
  await page.signOutByChoice();
  expect(own().map(([k, v]) => [k, v.replace(`ersion":"${APP_VERSION}"`, 'ersion":"0.26.1"')])).toEqual(before);
});

it('in, out, in, out, and a restore change nothing this browser owns [T2], and leave no account id behind [T3]', async () => {
  putInBrowser(aProject('b2', 'Browser two'));
  for (const [k, v] of Object.entries({
    'spertcfd-project-prefs': '{"b1":{"color":"teal"}}', 'spertcfd-kept-copies': '{"b2":"x"}', 'spert-theme': 'dark',
    'spert_firstRun_seen': 'true', 'spert_suppress_ls_warning': 'true', 'spertcfd-workspace-id': 'ws', 'spertcfd-active-project': 'b2',
  })) localStorage.setItem(k, v);
  const own = () => Object.fromEntries(Object.entries(everything()).filter(([k]) => k !== ACCEPTED && !k.startsWith('spertcfd-acct:')));
  const before = own();
  await loadPage(); // the boot is behind it
  const noAccountId = () => {
    for (const [k, v] of Object.entries(everything())) if (/\b(u1|a1)\b/.test(`${k} ${v}`)) throw new Error(`an account id in ${k}`);
  };
  let page = await signedIn();
  noAccountId();
  await page.signOutByChoice();
  noAccountId();
  page = await signedIn();
  await page.signOutByChoice();
  accept();
  localStorage.setItem(HINT, '1');
  world().currentUser = person('u1');
  page = await loadPage();
  expect(page.getSession().status).toBe('signedIn');
  expect(own()).toEqual(before);
  noAccountId();
  localStorage.setItem('spert-theme', 'a1'); // the control
  expect(noAccountId).toThrow('spert-theme');
});
