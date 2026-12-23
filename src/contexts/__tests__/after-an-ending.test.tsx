// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// What a session that ended was still waiting for, on the whole page: once its Firestore instance has ended the account
// never answers it (checked in the SDK), so nothing of the next session may wait for it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';

vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib());
vi.mock('next/navigation', async () => (await import('@/lib/account/__tests__/load-app')).navigation);

import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite';
import { button, click, loadApp, pageSettles, tiles } from '@/lib/account/__tests__/load-app';
import { accept, aProject, putInAccount, putInBrowser } from '@/lib/account/__tests__/page-load';

const enter = async (uid: string) => { accept(); act(() => world().report(person(uid))); await pageSettles(); };
const dialog = () => screen.getByRole('dialog');
const main = () => document.querySelector('main')!.textContent!;

beforeEach(() => {
  newWorld();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  putInBrowser(aProject('b1', 'Goes'));
  putInAccount('u1', aProject('c1', 'One'));
  putInAccount('u2', aProject('c2', 'Two'));
  putInAccount('u9', aProject('s1', 'Theirs'), { members: { u9: 'owner', u1: 'editor' } });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('an import the account has not answered', () => {
  const importOffline = async () => {
    world().online = false;
    const file = new File([JSON.stringify(aProject('imp1', 'Imported'))], 'x.json', { type: 'application/json' });
    fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [file] } });
    await vi.waitFor(async () => { await pageSettles(); button('Confirm import'); }); // the file is read
    await click('Confirm import');
  };

  it.each(['u1', 'u2'])('then "Keep them in this browser and sign out": %s signs in, and a move works at once', async (uid) => {
    const app = await loadApp();
    await enter('u1');
    await importOffline();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => { void app.signOutByChoice(); await vi.advanceTimersByTimeAsync(5_100); });
    await pageSettles();
    await click('Keep them in this browser and sign out');
    expect(app.getSession().status).toBe('signedOut');

    world().online = true;
    await enter(uid);
    if (!screen.queryByRole('dialog')) await click('Review…');
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: /^Goes/ }));
    await click('Move 1 project'); // no time passes in this test but what a settling page takes
    expect(dialog().textContent).toContain(`Moved 1 project into ${uid}@example.test.`);
    expect(world().projects().filter((p) => p.name === 'Goes').map((p) => p.owner)).toEqual([uid]);
  });

  it('control: in the same session a move waits for it', async () => {
    const app = await loadApp();
    await enter('u1');
    world().holds = (what) => what === 'set spertcfd_projects/imp1';
    await importOffline();
    world().online = true;
    act(() => world().connect());
    await click('Review…');
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: /^Goes/ }));
    await click('Move 1 project');
    // The account takes writes in order, so its silence proves nothing: a move that had begun would have its record here.
    const begun = () => Object.keys(localStorage).filter((k) => k.startsWith('spertcfd-acct:upload:')).length;
    expect([app.getSession().offer.moving, begun()]).toEqual([true, 0]);
    act(() => world().release());
    await pageSettles();
    expect(dialog().textContent).toContain('Moved 1 project');
    expect(begun()).toBe(1);
  });
});

describe('a list of projects the account has not answered', () => {
  it('then an ending elsewhere: this browser\'s projects are shown, and never that the account can\'t be reached', async () => {
    await loadApp();
    world().holds = (what) => what === 'list';
    await enter('u1');
    expect(tiles()).toEqual([]);
    act(() => world().report(null));
    await pageSettles();
    world().release();
    await pageSettles();
    expect(tiles()).toEqual(['Goes']);
    expect(main()).not.toContain('Couldn\'t reach your account.');
  });
});

describe('a Leave the account has not answered', () => {
  it('then an ending elsewhere: signed in again, the project says nothing of it, and can be left', async () => {
    await loadApp();
    await enter('u1');
    world().holds = (what) => what === 'set spertcfd_projects/s1';
    await click('Leave Theirs');
    await click(/^Leave/, screen.getByRole('alertdialog'));
    expect(main()).toContain('Leaving…');
    act(() => world().report(null));
    await pageSettles();
    world().release();
    await enter('u1');
    expect(tiles()).toEqual(['One', 'Theirs (Shared)']);
    expect(main()).not.toContain('Leaving…');
    await click('Leave Theirs');
    await click(/^Leave/, screen.getByRole('alertdialog'));
    expect(tiles()).toEqual(['One']);
    expect(world().docs.get('spertcfd_projects/s1')!.members).toEqual({ u9: 'owner' });
  });
});
