// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

import { beforeEach, describe, expect, it } from 'vitest';
import type { Project } from '@/types';
import { recordKept } from '@/lib/kept-copies';
import { excludedBecause, isCounted, listCandidates, readBrowserItem } from '../candidates';
import { contentFingerprint, holdKey, writeHold } from '../holds';
import { uploadKey } from '../keys';
import { dismiss } from '../records';
import { aProject, putInBrowser } from './page-load';

const put = (uid: string, id: string, state: string, fp = 'f') =>
  localStorage.setItem(uploadKey(uid, id), JSON.stringify({ accountId: 'acc1', at: '2026-12-18T00:00:00.000Z', fp, state, name: 'X' }));
const row = (p: Project, more: Partial<Project> = {}): Project => ({ ...p, owner: 'uidB', ...more });
const uploadedBy = (actor: string) => ({ _changeLog: [{ action: 'uploaded' as const, timestamp: 't', actor }] });
const offered = (rows: Project[], uid = 'uidB') => listCandidates(uid, rows).map((c) => `${c.name}${c.may ? ' (may)' : ''}`);

function held(uid: string, id: string, project: Project, more: { shared?: boolean; mayHaveLanded?: boolean } = {}) {
  const [driverId, projectId] = id.split('.');
  writeHold(holdKey(uid, driverId, projectId), {
    sourceId: projectId, name: project.name, at: `2026-12-18T00:00:0${driverId.length}.000Z`, fp: contentFingerprint(project), project,
    shared: false, mayHaveLanded: false, ...more,
  });
}

beforeEach(() => localStorage.clear());

describe('a record decides first', () => {
  it('another account’s unfinished move takes the item out for everyone', () => {
    putInBrowser(aProject('X'), aProject('Y'));
    put('uidA', 'X', 'pending');
    expect(offered([])).toEqual(['Y']);
  });

  it('another account’s moved or kept record does not', () => {
    putInBrowser(aProject('X'), aProject('Y'));
    put('uidA', 'X', 'moved');
    put('uidA', 'Y', 'kept');
    expect(offered([])).toEqual(['X', 'Y']);
  });

  it('this account’s kept copy is out until it is edited, and a moved one is out', () => {
    putInBrowser(aProject('K1'), aProject('K2'), aProject('M1'));
    put('uidB', 'K1', 'kept', readBrowserItem('K1')!.fp);
    put('uidB', 'K2', 'kept', 'as it was');
    put('uidB', 'M1', 'moved', readBrowserItem('M1')!.fp);
    expect(offered([])).toEqual(['K2']);
  });

  it('an edited kept copy counts, though the account has what it was moved as', () => {
    const p = aProject('K');
    putInBrowser(p);
    put('uidB', 'K', 'kept', 'as it was');
    expect(listCandidates('uidB', [row({ ...p, id: 'acc1' }, uploadedBy('uidB'))]).map(isCounted)).toEqual([true]);
  });

  it('a record that cannot be read counts as unfinished', () => {
    putInBrowser(aProject('X'));
    localStorage.setItem(uploadKey('uidB', 'X'), '{"accountId"');
    expect(offered([])).toEqual([]);
  });

  it('is read from the right, whatever the uid holds', () => {
    put('a:b', 'Y', 'pending');
    expect(excludedBecause('uidB', 'Y')).not.toBeNull();
    expect(excludedBecause('uidB', 'Z')).toBeNull();
  });
});

describe('the recogniser', () => {
  const mine = aProject('p1', 'Mine');
  const edited = { ...mine, snapshots: [...mine.snapshots, { date: '2026-01-06', counts: { s1: 9 } }] };
  beforeEach(() => putInBrowser(mine));

  it('the same id, the same work: known, whatever the settings and the edit time', () => {
    expect(offered([row(mine, { updatedAt: 'later', settings: { ...mine.settings, showWipWarnings: false } })])).toEqual([]);
  });
  it('the same id, other work: may be there, not counted', () => {
    expect(offered([row(edited)])).toEqual(['Mine (may)']);
    expect(listCandidates('uidB', [row(edited)]).map(isCounted)).toEqual([false]);
  });
  it('the same id, as Keep Local Copy wrote it, and the account edited since: known', () => {
    recordKept(mine);
    expect(offered([row(edited)])).toEqual([]);
  });
  it('an upload by this person: known, or may be there once edited', () => {
    expect(offered([row(mine, { id: 'other', ...uploadedBy('uidB') })])).toEqual([]);
    expect(offered([row(edited, { id: 'other', ...uploadedBy('uidB') })])).toEqual(['Mine (may)']);
  });
  it('an upload by someone else, or none: a candidate like any other', () => {
    expect(offered([row(mine, { id: 'other', ...uploadedBy('uidA') })])).toEqual(['Mine']);
    expect(offered([row(mine, { id: 'other' })])).toEqual(['Mine']);
  });
  it('a missing count is a 0, and the stored order of days and states is no work', () => {
    const same = { ...mine, workflow: [...mine.workflow].reverse(), snapshots: [{ date: '2026-01-05', counts: { s2: 1, s1: 3, gone: 0 } }] };
    expect(offered([row(same)])).toEqual([]);
  });
});

describe('holds', () => {
  const p = aProject('src', 'Held');
  it('are offered to their own account alone, counted unless they may have landed', () => {
    held('uidB', 'd1.src', p, { shared: true });
    held('uidB', 'd22.src', p, { mayHaveLanded: true });
    held('uidA', 'd1.src', p);
    expect(listCandidates('uidB', []).map(({ id, shared, may }) => ({ id, shared, may }))).toEqual([
      { id: 'd1.src', shared: true, may: false }, { id: 'd22.src', shared: false, may: true },
    ]);
  });
  it('are out once the account’s own project has all of it, settings too', () => {
    held('uidB', 'd1.src', p);
    expect(offered([row({ ...p, settings: { ...p.settings, showWipWarnings: false } })])).toEqual(['Held']);
    expect(offered([row(p, { id: 'another' })])).toEqual(['Held']);
    expect(offered([row(p)])).toEqual([]);
  });
  it('are out while their move is not finished', () => {
    held('uidB', 'd1.src', p);
    put('uidB', 'd1.src', 'pending');
    expect(offered([])).toEqual([]);
  });
});

it('"Don’t show again" takes an item out of the count, not out of the list', () => {
  putInBrowser(aProject('X'), aProject('Y'));
  dismiss('uidB', ['X']);
  expect(listCandidates('uidB', []).map((c) => [c.id, isCounted(c)])).toEqual([['X', false], ['Y', true]]);
  expect(listCandidates('uidA', []).every(isCounted)).toBe(true);
});
