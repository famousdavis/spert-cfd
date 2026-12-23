// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** The cloud driver at a flush, an ending and a dispose (v0.27.0): what counts as unsent, and what waits for it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase/firestore', async () => (await import('./fake-account')).firestore);
vi.mock('@/lib/callables', () => ({}));

import type { Project } from '@/types';
import { CloudPage, coded, watch, type Answer } from './cloud-page';
import { fakeLocalStorage, holdKeys, settle } from './fake-account';

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const NOTHING = { projects: [], others: false };

let page: CloudPage;
beforeEach(async () => {
  vi.useFakeTimers();
  fakeLocalStorage();
  page = await new CloudPage().open();
});
afterEach(() => {
  page.driver.cancelPendingSaves();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A flush asked for now, and what the driver says is unsent. */
function flushing(): Answer {
  return watch(page.driver.flush());
}
const settingsAnswered = async () => {
  for (const answer of page.account.holdSettings!.splice(0)) answer();
  await settle();
};

describe('a flush', () => {
  it('ends at once when nothing is unsent', async () => {
    const flush = flushing();
    await settle();
    expect(flush.v).toBe('resolved');
    expect([page.driver.isUnsent(), page.driver.unsentWork()]).toEqual([false, NOTHING]);
  });

  it('sends a waiting edit now, and ends when it is answered', async () => {
    page.renames('B');
    page.edits({ name: 'C' });
    const flush = flushing();
    expect(page.account.attempts).toBe(1);
    expect(page.driver.unsentWork()).toEqual({ projects: ['p'], others: false });
    await page.account.step('ok');
    await page.account.step('ok');
    expect(flush.v).toBe('pending');
    await page.account.run();
    expect(flush.v).toBe('resolved');
    expect(page.driver.isUnsent()).toBe(false);
  });

  it('ends when a save is given up', async () => {
    page.renames('B');
    const flush = flushing();
    await page.account.failWith('permission-denied');
    expect(flush.v).toBe('resolved');
  });

  it('waits for a colour, sent at once', async () => {
    await page.driver.loadProjectList(); // the person's settings are read with it
    page.account.holdSettings = [];
    expect(page.driver.setProjectPref('p', 'color', 'teal')).toBeNull();
    expect(page.driver.unsentWork()).toEqual({ projects: [], others: true });
    const flush = flushing();
    await settle();
    expect(page.account.settings).toHaveLength(1);
    expect(flush.v).toBe('pending');
    await settingsAnswered();
    expect(flush.v).toBe('resolved');
    expect(page.driver.isUnsent()).toBe(false);
  });

  it('waits for a Delete, and for its place in the order', async () => {
    page.account.holdSettings = [];
    const made = watch(page.driver.deleteProject('p'));
    const flush = flushing();
    expect(page.driver.unsentWork().others).toBe(true);
    page.account.deletes[0].resolve();
    await settle();
    expect(flush.v).toBe('pending');
    await settingsAnswered();
    expect([made.v, flush.v]).toEqual(['resolved', 'resolved']);
  });

  it.each([['made', ''], ['refused', 'permission-denied']])('waits for a Leave (%s)', async (_how, code) => {
    void page.driver.leaveProject('p').catch(() => {});
    const flush = flushing();
    await settle();
    expect(page.driver.unsentWork().others).toBe(true);
    expect(flush.v).toBe('pending');
    if (code) await page.account.failWith(code);
    else await page.account.run();
    await settle();
    expect(flush.v).toBe('resolved');
    expect(page.driver.unsentWork()).toEqual(NOTHING);
  });

  it('waits for a create, and for its place in the order, with no gap between the two', async () => {
    page.account.holdSettings = [];
    const made = watch(page.driver.createProject({ ...page.shown, id: 'n' } as Project));
    const flush = flushing();
    expect(page.driver.unsentWork()).toEqual({ projects: ['n'], others: false });
    page.account.creates[0].resolve();
    await settle();
    expect(page.driver.unsentWork()).toEqual({ projects: [], others: true });
    expect(flush.v).toBe('pending');
    await settingsAnswered();
    expect([made.v, flush.v]).toEqual(['resolved', 'resolved']);
  });

  it('ends when a create is refused', async () => {
    const made = watch(page.driver.createProject({ ...page.shown, id: 'n' } as Project));
    const flush = flushing();
    page.account.creates[0].reject(coded('permission-denied'));
    await settle();
    expect([made.v, flush.v]).toEqual(['rejected:permission-denied', 'resolved']);
    expect(page.driver.isUnsent()).toBe(false);
  });

  it('does not outlive an ending', async () => {
    page.renames('B');
    const flush = flushing();
    page.driver.endSession('keep');
    await settle();
    expect(flush.v).toBe('resolved');
  });
});

describe('an ending', () => {
  it('Keep holds every project with unsent work, a create among them, and names one storage refused', async () => {
    page.renames('B');
    void page.driver.createProject({ ...page.shown, id: 'n', name: 'New' } as Project);
    const write = localStorage.setItem.bind(localStorage);
    vi.stubGlobal('localStorage', Object.assign(localStorage, {
      setItem: (k: string, v: string) => {
        if (k.endsWith('.n')) throw new DOMException('full', 'QuotaExceededError');
        write(k, v);
      },
    }));
    expect(page.driver.endSession('keep')).toEqual({ held: ['p'], notHeld: ['n'] });
    expect(holdKeys()).toHaveLength(1);
  });

  it('a change that lands after it leaves the hold of the newer one as it is', async () => {
    page.types(5);
    await wait(200);
    await page.account.step('ok');
    page.types(6);
    expect(page.driver.endSession!('keep').held).toHaveLength(1);
    const [key] = holdKeys();
    const kept = localStorage.getItem(key);
    expect(JSON.parse(kept!).project.snapshots[0].counts.s1).toBe(6);
    await page.account.step('ok');
    await page.account.step('ok');
    await wait(60_000);
    expect([holdKeys(), localStorage.getItem(key)]).toEqual([[key], kept]);
  });

  it('answers the savers, whose writes are moot', async () => {
    const save = page.renames('B');
    await settle();
    page.driver.endSession('keep');
    await settle();
    expect(save.v).toBe('resolved');
  });
});

describe('a dispose', () => {
  it('ends every listener, and none opens after it; unsent work is still sent', async () => {
    page.renames('B');
    page.driver.dispose();
    expect(page.account.listener).toBeNull();
    page.driver.onProjectChange('p', () => {});
    expect(page.account.listener).toBeNull();
    page.answers([]);
    await page.account.run();
    await wait(1000);
    expect(page.account.doc!.name).toBe('B');
  });
});
