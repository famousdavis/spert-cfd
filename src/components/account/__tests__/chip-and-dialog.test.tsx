// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// The chip, the account dialog and the sign-in, on the whole page over the fake account (T1, T7, T9, T11).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib());
vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation);

import { authModule, newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { button, click, loadApp, pageSettles, tiles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';
import { CFD_WORDS } from '@/lib/account/words';
import { signInErrorMessage } from '@/lib/spert-account';

const ada = () => ({ ...person('u1'), displayName: 'Ada Lovelace' }) as ReturnType<typeof person>;
const chip = () => document.querySelector<HTMLButtonElement>('header .sf-chip')!;
const dialog = () => screen.getByRole('dialog');
const title = () => within(dialog()).getByRole('heading').textContent;

beforeEach(() => {
  newWorld();
  authModule.signInWithPopup.mockClear();
  world().popup = ada;
  putInAccount('u1', aProject('c1', 'In the account'));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });

/** From the chip, through the Terms. */
async function signIn(how = 'Sign in with Google') {
  await click('Sign in');
  await click(how);
  if (screen.queryByRole('checkbox', { name: /I have read/ })) {
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read/ }));
    await click('Enable Cloud Storage');
  }
}

describe('the chip [T7]', () => {
  it('is there in each of the three states, under its name, and opens the dialog except while a session is restored', async () => {
    localStorage.setItem('spertcfd-acct:hint', '1');
    accept();
    let known!: () => void;
    world().authReady = new Promise<void>((r) => { known = r; });
    world().currentUser = ada();
    await loadApp();
    const seen = () => [chip().getAttribute('aria-label'), chip().getAttribute('aria-disabled'), chip().getAttribute('aria-haspopup'), chip().dataset.sfAccount];
    expect(seen()).toEqual(['Account, checking sign-in', 'true', null, '1']);
    expect(chip().textContent).toBe('Account');
    fireEvent.click(chip());
    expect(screen.queryByRole('dialog')).toBeNull();

    known();
    await pageSettles();
    expect(seen()).toEqual(['Signed in as Ada. Open account.', null, 'dialog', '1']);
    fireEvent.click(chip());
    expect(title()).toBe('Account');
    expect(dialog().textContent).toContain('Ada Lovelaceu1@example.test');
    expect(dialog().textContent).toContain('Your projects are saved to your account.');

    await click('Sign out');
    expect(seen()).toEqual(['Sign in', null, 'dialog', '1']);
    expect(chip().textContent).toBe('Local onlySign in');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('[data-account-status]')!.textContent).toBe('Signed out. Showing the projects saved in this browser.');
  });

  it('has a person with no name go by the email', async () => {
    localStorage.setItem('spertcfd-acct:hint', '1');
    accept();
    world().currentUser = { ...ada(), displayName: null } as ReturnType<typeof person>;
    await loadApp();
    expect(chip().getAttribute('aria-label')).toBe('Signed in as u1. Open account.');
  });
});

describe('signing in from the dialog [T1]', () => {
  it('asks for the Terms once, shows the account\'s projects, and stays open on its signed-in view', async () => {
    putInBrowser(aProject('b1', 'Mine here'));
    await loadApp();
    await click('Sign in');
    expect(title()).toBe('Sign in');
    await click('Sign in with Google');
    const agree = screen.getByRole('checkbox', { name: /I have read/ });
    expect((button('Enable Cloud Storage') as HTMLButtonElement).disabled).toBe(true);
    expect(authModule.signInWithPopup).not.toHaveBeenCalled(); // no window before the Terms
    fireEvent.click(agree);
    await click('Enable Cloud Storage');
    expect(authModule.signInWithPopup).toHaveBeenCalledTimes(1);
    expect(tiles()).toEqual(['In the account']);
    expect(title()).toBe('Account');
    expect(within(dialog()).getByText(/This browser has 1 project that isn't in your account\./)).toBeTruthy();
  });

  it.each([['10-26-2026', true], ['12-31-2026', false]])('the Terms of %s, accepted in another tab meanwhile: asked again is %s', async (version, asked) => {
    await loadApp(); // with nobody signed in, a page load forgets a stored acceptance
    localStorage.setItem('spert_tos_accepted_version', version);
    await click('Sign in');
    await click('Sign in with Google');
    expect(screen.queryByRole('checkbox', { name: /I have read/ }) !== null).toBe(asked);
    expect(authModule.signInWithPopup).toHaveBeenCalledTimes(asked ? 0 : 1);
  });

  it('gives way to the offer when there is one that is their own', async () => {
    await loadApp();
    await click('Load Sample');
    await signIn();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(title()).toBe('Move Projects into Your Account');
  });

  it('the Terms\' Cancel and Escape leave no acceptance, and the dialog under them where it was', async () => {
    await loadApp();
    await click('Sign in');
    for (const leave of [() => click('Cancel'), async () => { fireEvent.keyDown(document, { key: 'Escape' }); await pageSettles(); }]) {
      await click('Sign in with Microsoft');
      expect(screen.getByRole('checkbox', { name: /I have read/ })).toBeTruthy();
      await leave();
      expect(title()).toBe('Sign in');
    }
    expect(localStorage.getItem('spert_tos_accepted_version')).toBeNull();
    expect(authModule.signInWithPopup).not.toHaveBeenCalled();
  });

  it('while the window is open both buttons are off, the pressed one says so, and nothing closes the dialog', async () => {
    let answer!: () => void;
    const open = new Promise<void>((r) => { answer = r; });
    await loadApp();
    authModule.signInWithPopup.mockImplementationOnce(async () => { await open; throw Object.assign(new Error('x'), { code: 'auth/popup-closed-by-user' }); });
    await signIn('Sign in with Microsoft');
    const buttons = within(dialog()).getAllByRole('button').filter((b) => b.textContent);
    expect(buttons.map((b) => [b.textContent, (b as HTMLButtonElement).disabled])).toEqual([['Sign in with Google', true], ['Signing in…', true]]);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(title()).toBe('Sign in');
    answer();
    await pageSettles();
    expect((button('Sign in with Microsoft') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('a sign-in that fails [T11]', () => {
  const token = 'a'.repeat(32);
  it.each(['auth/popup-blocked', 'auth/network-request-failed', 'auth/account-exists-with-different-credential', 'auth/operation-not-allowed'])('%s: the dialog and the invitation say the module\'s line, whichever of them was used', async (code) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    sessionStorage.setItem('spert:pendingInviteToken', token);
    accept();
    localStorage.setItem('spertcfd-acct:boot', '1'); // a browser this release has been in: a stored acceptance is no sign of a session
    await loadApp();
    world().popup = () => code;
    const said = signInErrorMessage(code, 'google', CFD_WORDS)!.join('');
    const banner = () => document.querySelector<HTMLElement>('.sf-notice--info')!;
    const lines = (box: HTMLElement) => within(box).queryAllByRole('alert').map((e) => e.textContent);

    await click('Sign in with Google', banner());
    if (screen.queryByRole('checkbox', { name: /I have read/ })) { fireEvent.click(screen.getByRole('checkbox', { name: /I have read/ })); await click('Enable Cloud Storage'); }
    expect(lines(banner())).toEqual([said]);

    fireEvent.click(chip());
    await click('Sign in with Google', dialog());
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read/ })); // a failed sign-in takes the acceptance back
    await click('Enable Cloud Storage');
    expect(lines(dialog())).toEqual([said]);
  });

  it('a window the person closed says nothing', async () => {
    await loadApp();
    world().popup = () => 'auth/popup-closed-by-user';
    await signIn();
    expect(title()).toBe('Sign in');
    expect(within(dialog()).queryByRole('alert')).toBeNull();
  });
});

describe('the question at a sign-out', () => {
  async function unsent() {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const app = await loadApp();
    accept();
    act(() => world().report(ada()));
    await pageSettles();
    await click('Open CFD for In the account');
    world().online = false;
    await click('Add Row');
    await click('Add');
    await click('Signed in as Ada. Open account.');
    await click('Sign out');
    return app;
  }

  it('sends first, with nothing to press; then asks, its first choice focused; Escape is "Stay signed in"', async () => {
    const app = await unsent();
    const buttons = () => within(dialog()).getAllByRole('button').map((b) => [b.getAttribute('aria-label') ?? b.textContent, (b as HTMLButtonElement).disabled]);
    expect(buttons()).toEqual([['Close', true], ['Signing out…', true]]);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(buttons()).toEqual([['Close', false], ['Stay signed in', false], ['Keep them in this browser and sign out', false], ['Sign out anyway', false]]);
    expect(dialog().textContent).toContain('Some changes haven\'t reached your account yet.');
    expect(document.activeElement).toBe(button('Stay signed in'));
    fireEvent.keyDown(document, { key: 'Escape' });
    await pageSettles();
    expect(app.getSession()).toMatchObject({ status: 'signedIn', question: null, dialogOpen: false });
    world().connect();
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(world().projects().find((p) => p.id === 'c1')!.snapshots).toHaveLength(2);
  });

  it('does not say the projects are saved while it stands; "Stay signed in" brings the line back [BB5]', async () => {
    await unsent();
    const saved = () => dialog().textContent!.includes('Your projects are saved to your account.');
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect([dialog().textContent!.includes('Some changes haven\'t reached your account yet.'), saved()]).toEqual([true, false]);
    await click('Stay signed in');
    expect([title(), saved()]).toEqual(['Account', true]);
  });

  it('"Keep them": this browser\'s projects, nothing said, and the next sign-in offers the held one', async () => {
    const app = await unsent();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await click('Keep them in this browser and sign out');
    expect(app.getSession().status).toBe('signedOut');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('[data-sf="notices"] .sf-notice--caution [role="status"]')).toBeNull();
    expect(screen.queryByText(/kept in this browser/)).toBeNull();
    world().connect();
    await signIn();
    expect(title()).toBe('Move Projects into Your Account');
    expect(screen.getByRole('checkbox', { name: /Unsent changes to In the account/ })).toBeTruthy();
  });
});

describe('no reload [T9]', () => {
  it('a sign-in, a move and a sign-out load no page', async () => {
    let loads = 0; // jsdom loads no page: it reports that it was asked to
    const { virtualConsole } = (globalThis as unknown as { jsdom: { virtualConsole: { on(event: string, heard: (e: Error) => void): void } } }).jsdom;
    virtualConsole.on('jsdomError', (e) => { if (/navigation/.test(e.message)) loads++; });
    await loadApp();
    await click('Load Sample');
    await signIn();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    await click('Move 1 project');
    await click('Close', screen.getByText(/^Moved 1 project/).closest('[role="dialog"]') as HTMLElement).catch(() => {});
    await click('Signed in as Ada. Open account.');
    await click('Sign out');
    expect(chip().textContent).toBe('Local onlySign in');
    expect(loads).toBe(0);
    window.location.reload(); // control: a load is seen
    expect(loads).toBe(1);
  });
});
