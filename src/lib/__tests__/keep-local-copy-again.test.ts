// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

// v0.26.1 (ACCT26 CL-03, R2): Keep Local Copy in a browser that already holds
// the project. Until v0.26.0 the second copy was written over the first, with
// everything done on it. The real keepLocalCopy and local driver over a store
// that can refuse a write; the cloud driver is a fake holding the account.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Project } from '@/types';
import type { StorageDriver } from '../storage-driver';
import type { ProjectPrefs } from '../project-prefs';
import { keepLocalCopy } from '../keep-local-copy';
import { createLocalStorageDriver } from '../local-storage-driver';
import { LS_KEPT_COPIES, LS_PROJECT_PREFS } from '../constants';

// ── This browser ─────────────────────────────────────────
let store: Map<string, string>;
let refuse: (key: string, value: string) => boolean;
const browser = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (refuse(k, v)) throw new DOMException('full', 'QuotaExceededError');
    store.set(k, v);
  },
  removeItem: (k: string) => { store.delete(k); },
};
const KEY = 'cfd-lab-project-';
const stored = (id: string) => JSON.parse(store.get(KEY + id)!) as Project;
const listed = () => (JSON.parse(store.get('cfd-lab') ?? '{"projectIds":[]}') as { projectIds: string[] }).projectIds;
const days = (p: Project) => p.snapshots.map((s) => Number(s.date.slice(8)));
/** Every project data key, listed or not: "name{days}", in list order, unlisted last. */
const held = () => {
  const ids = [...store.keys()].filter((k) => k.startsWith(KEY)).map((k) => k.slice(KEY.length));
  const show = (id: string) => `${stored(id).name}{${days(stored(id))}}`;
  return [...listed().map(show), ...ids.filter((id) => !listed().includes(id)).map((id) => `unlisted ${show(id)}`)];
};
const dump = () => Object.fromEntries(store);

// ── The account ──────────────────────────────────────────
let account: Project[];
let prefs: ProjectPrefs;
let whileReading: () => void;
const project = (id: string, name: string, on: number[], more: Partial<Project> = {}): Project => ({
  id,
  name,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  workflow: [
    { id: 'bl', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
    { id: 'dn', name: 'Done', color: '#22c55e', category: 'done', order: 1 },
  ],
  snapshots: on.map((d) => ({ date: `2026-12-${String(d).padStart(2, '0')}`, counts: { bl: d, dn: 0 } })),
  settings: { gridSortNewestFirst: false, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  owner: 'u1',
  members: { u1: 'owner', u2: 'editor' },
  _originRef: 'u1',
  _changeLog: [{ action: 'created', timestamp: '2026-12-01T00:00:00.000Z', actor: 'u1' }],
  ...more,
});
const cloud = () => ({
  loadProject: async (id: string) => {
    const found = account.find((p) => p.id === id);
    await Promise.resolve();
    whileReading();
    return found ? structuredClone(found) : null;
  },
  getProjectPrefs: () => ({ status: 'ready', prefs }),
}) as unknown as StorageDriver;
const keep = () => keepLocalCopy(account.map(({ id, name }) => ({ id, name })), cloud());

/** An edit made in this browser, saved as the app saves it. */
const edit = (id: string, change: (p: Project) => void) => {
  const p = stored(id);
  change(p);
  void createLocalStorageDriver().saveProject(p, stored(id));
};
const record = (id: string, day: number) =>
  edit(id, (p) => { p.snapshots = [...p.snapshots, ...project('x', 'x', [day]).snapshots]; });
/** A click into a cell and away: the project is saved, an empty cell as 0, the days sorted. */
const look = (id: string) => edit(id, (p) => { p.snapshots.forEach((s) => { s.counts = { ...s.counts, qa: 0 }; }); });

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  store = new Map();
  refuse = () => false;
  account = [project('c1', 'Board', [1])];
  prefs = {};
  whileReading = () => {};
  vi.stubGlobal('localStorage', browser);
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  log.mockRestore();
});

describe('CL-03: a kept copy someone worked on', () => {
  it('is kept as "Board (copy)", right after the fresh one from the account', async () => {
    account.push(project('c2', 'Other', [1]));
    await keep();
    record('c1', 2);
    record('c1', 3);
    account[0] = project('c1', 'Board', [1, 11]);
    expect(await keep()).toEqual({ copied: ['c1', 'c2'] });
    expect(held()).toEqual(['Board{1,11}', 'Board (copy){1,2,3}', 'Other{1}']);
  });

  it.each<[string, (p: Project) => void]>([
    ['its name', (p) => { p.name = 'Renamed here'; }],
    ['its workflow', (p) => { p.workflow[0].wipLimit = 4; }],
    ['one count', (p) => { p.snapshots[0].counts.dn = 7; }],
  ])('whatever the work was: %s', async (_what, change) => {
    await keep();
    edit('c1', change);
    const mine = stored('c1');
    await keep();
    const copy = stored(listed()[1]);
    expect(copy.name).toBe(`${mine.name} (copy)`);
    expect([copy.workflow, copy.snapshots, copy.settings]).toEqual([mine.workflow, mine.snapshots, mine.settings]);
    expect([stored('c1').name, stored('c1').workflow, stored('c1').snapshots]).toEqual([account[0].name, account[0].workflow, account[0].snapshots]);
  });

  it('the copy is a project of its own: a new id, its colour and archive, none of the account\'s people or history', async () => {
    await keep();
    record('c1', 2);
    store.set(LS_PROJECT_PREFS, JSON.stringify({ c1: { color: 'purple', archived: true } }));
    prefs = { c1: { color: 'teal' } };
    await keep();
    const [, copyId] = listed();
    expect(copyId).not.toBe('c1');
    expect(JSON.parse(store.get(LS_PROJECT_PREFS)!)).toEqual({ c1: { color: 'teal' }, [copyId]: { color: 'purple', archived: true } });
    for (const field of ['owner', 'members', '_originRef', '_changeLog']) expect(stored(copyId)).not.toHaveProperty(field);
  });

  it.each<[string, ProjectPrefs[string]]>([
    ['a colour and no archive', { color: 'purple' }],
    ['an archive and no colour', { archived: true }],
  ])('carries %s', async (_what, pref) => {
    await keep();
    record('c1', 2);
    store.set(LS_PROJECT_PREFS, JSON.stringify({ c1: pref }));
    await keep();
    expect(JSON.parse(store.get(LS_PROJECT_PREFS)!)).toEqual({ [listed()[1]]: pref });
  });

  it('three rounds of work make three copies, each with its own', async () => {
    for (const day of [2, 3, 4]) {
      await keep();
      record('c1', day);
    }
    await keep();
    expect(held()).toEqual(['Board{1}', 'Board (copy 3){1,4}', 'Board (copy 2){1,3}', 'Board (copy){1,2}']);
  });

  it('a copy kept before this release (no record) and worked on is saved too', async () => {
    await keep();
    store.delete(LS_KEPT_COPIES);
    record('c1', 2);
    await keep();
    expect(held()).toEqual(['Board{1}', 'Board (copy){1,2}']);
  });

  it('one whose work left it as the account has it is refreshed: nothing would be lost', async () => {
    await keep();
    record('c1', 2);
    account[0] = project('c1', 'Board', [1, 2]);
    await keep();
    expect(held()).toEqual(['Board{1,2}']);
  });
});

describe('a kept copy nobody worked on is refreshed, with no "(copy)"', () => {
  it('four Keeps in a row, the account worked on between them and the copy only looked at', async () => {
    const on = [1];
    for (const day of [11, 12, 13, 14]) {
      account[0] = project('c1', 'Board', [...on]);
      await keep();
      look('c1');
      edit('c1', (p) => { p.settings.metricsPeriod = { kind: 'days', value: 30 }; });
      expect(held()).toEqual([`Board{${on}}`]);
      on.push(day);
    }
    expect(days(stored('c1'))).toEqual([1, 11, 12, 13]);
  });

  it('a copy from before this release that still equals the account\'s version: refreshed, and recorded from now on', async () => {
    await keep();
    store.delete(LS_KEPT_COPIES);
    await keep();
    expect(held()).toEqual(['Board{1}']);
    account[0] = project('c1', 'Board', [1, 11]);
    await keep();
    expect(held()).toEqual(['Board{1,11}']);
  });

  it('a copy from before this release that differs, though nobody changed it: saved once as "(copy)", then never again', async () => {
    await keep();
    store.delete(LS_KEPT_COPIES);
    for (const on of [[1, 11], [1, 11, 12]]) {
      account[0] = project('c1', 'Board', on);
      await keep();
    }
    expect(held()).toEqual(['Board{1,11,12}', 'Board (copy){1}']);
  });

  it('a version this app wrote but cannot read (a cloud name that was set aside) is refreshed once the account\'s is right', async () => {
    account[0] = project('c1', '', [1]);
    await keep();
    account[0] = project('c1', 'Board', [1, 11]);
    await keep();
    expect(held()).toEqual(['Board{1,11}']);
  });
});

describe('when and what it tests', () => {
  it('the account is read first: a day recorded in another tab during that read is saved, not overwritten', async () => {
    await keep();
    whileReading = () => { whileReading = () => {}; record('c1', 5); };
    await keep();
    expect(held()).toEqual(['Board{1}', 'Board (copy){1,5}']);
  });

  // The fake account above answers within one task, so no other tab could act
  // between the test and the write. This one takes a task of its own for each
  // read, and the other tab's day comes in the very next one.
  it('nothing is awaited on the network between the test and the write: a day recorded in the next task is not overwritten', async () => {
    await keep();
    record('c1', 2);
    let reads = 0;
    const slow = {
      ...cloud(),
      loadProject: async () => {
        await new Promise((res) => setTimeout(res, 0));
        if (reads++ === 0) setTimeout(() => record('c1', 5), 0);
        return structuredClone(account[0]);
      },
    } as unknown as StorageDriver;
    await keepLocalCopy([{ id: 'c1', name: 'Board' }], slow);
    await new Promise((res) => setTimeout(res, 20));
    expect(held()).toEqual(['Board{1,5}', 'Board (copy){1,2}']);
  });

  it('a stored value no list names is saved too, right after the fresh one, and both are listed', async () => {
    account.push(project('c2', 'Other', [1]));
    await keep();
    await createLocalStorageDriver().deleteProject('c1');
    void createLocalStorageDriver().saveProject(project('c1', 'Board', [1, 6]), project('c1', 'Board', [1]));
    expect(held()).toEqual(['Other{1}', 'unlisted Board{1,6}']);
    await keep();
    expect(held()).toEqual(['Other{1}', 'Board{1}', 'Board (copy){1,6}']);
  });

  it('two people keeping the same shared project in one browser: the first one\'s changes stay', async () => {
    await keep();
    record('c1', 7);
    account = [project('c1', 'Board', [1, 11], { owner: 'u2', members: { u1: 'editor', u2: 'owner' } }), project('c9', 'Bo\'s own', [1])];
    await keep();
    expect(held()).toEqual(['Board{1,11}', 'Board (copy){1,7}', 'Bo\'s own{1}']);
  });
});

describe('the copy\'s name', () => {
  it('is free in this browser', async () => {
    await keep();
    await createLocalStorageDriver().createProject(project('mine', ' board (COPY)', [9]));
    record('c1', 2);
    await keep();
    expect(held()).toEqual(['Board{1}', 'Board (copy 2){1,2}', ' board (COPY){9}']);
  });

  it('is free in the account too, whether or not that project has been copied yet', async () => {
    await keep();
    record('c1', 2);
    account.push(project('c2', 'Board (copy)', [8]));
    await keep();
    expect(held()).toEqual(['Board{1}', 'Board (copy 2){1,2}', 'Board (copy){8}']);
  });

  it('is free of the account\'s name just read, which the tab\'s list does not have yet', async () => {
    await keep();
    record('c1', 2);
    account[0] = project('c1', 'Board (copy)', [1]);
    await keepLocalCopy([{ id: 'c1', name: 'Board' }], cloud());
    expect(held()).toEqual(['Board (copy){1}', 'Board (copy 2){1,2}']);
  });
});

describe('a refused write (storage full)', () => {
  /** One worked copy of Board with a colour, the account ahead of it, and a second project that must still be copied. */
  beforeEach(async () => {
    await keep();
    record('c1', 2);
    store.set(LS_PROJECT_PREFS, JSON.stringify({ c1: { color: 'pink' } }));
    prefs = { c1: { color: 'pink' } };
    account = [project('c1', 'Board', [1, 11]), project('c2', 'Other', [1])];
  });
  const isCopy = (k: string) => k.startsWith(KEY) && ![`${KEY}c1`, `${KEY}c2`].includes(k);
  /** Refuse `c1`'s own writes only, and check that Other was still copied and everything else is as it was. */
  async function keepsAsItWas() {
    const before = dump();
    expect(await keep()).toEqual({ copied: ['c2'] });
    expect(held()).toEqual(['Board{1,2}', 'Other{1}']);
    for (const key of [`${KEY}c1`, LS_PROJECT_PREFS]) expect(store.get(key)).toBe(before[key]);
    expect(JSON.parse(store.get(LS_KEPT_COPIES)!).c1).toBe(JSON.parse(before[LS_KEPT_COPIES]).c1);
  }

  it('of the "(copy)": this project is not copied, its version here untouched, the rest go on', async () => {
    refuse = (k) => isCopy(k);
    await keepsAsItWas();
  });

  it('of the "(copy)"\'s list entry: the same, and no data is left that no list names', async () => {
    refuse = (k, v) => k === 'cfd-lab' && (JSON.parse(v).projectIds as string[]).some((id) => isCopy(KEY + id));
    await keepsAsItWas();
  });

  it('of the account\'s version, after the copy was saved: the copy goes again, its colour too, however often it is tried', async () => {
    refuse = (k, v) => k === `${KEY}c1` && v.includes('2026-12-11');
    for (let i = 0; i < 3; i++) await keepsAsItWas();
  });

  it('of the copy\'s colour: it goes on without it', async () => {
    refuse = (k, v) => k === LS_PROJECT_PREFS && Object.keys(JSON.parse(v)).length > 1;
    expect(await keep()).toEqual({ copied: ['c1', 'c2'] });
    expect(held()).toEqual(['Board{1,11}', 'Board (copy){1,2}', 'Other{1}']);
    expect(JSON.parse(store.get(LS_PROJECT_PREFS)!)).toEqual({ c1: { color: 'pink' } });
  });

  it('of the record: it goes on without it, and at worst one more copy is saved later', async () => {
    refuse = (k) => k === LS_KEPT_COPIES;
    expect(await keep()).toEqual({ copied: ['c1', 'c2'] });
    expect(held()).toEqual(['Board{1,11}', 'Board (copy){1,2}', 'Other{1}']);
    refuse = () => false;
    await keep();
    expect(held()).toEqual(['Board{1,11}', 'Board (copy){1,2}', 'Other{1}']);
  });

  it('a value no list names keeps its data, listed or not listed as it was', async () => {
    store.set('cfd-lab', JSON.stringify({ version: '0.0.0', activeProjectId: null, projectIds: [] }));
    refuse = (k, v) => k === 'cfd-lab' && (JSON.parse(v).projectIds as string[]).includes('c1');
    expect(await keep()).toEqual({ copied: ['c2'] });
    expect(held()).toEqual(['Other{1}', 'unlisted Board{1,2}']);
    refuse = (k, v) => k === `${KEY}c1` && v.includes('2026-12-11');
    expect(await keep()).toEqual({ copied: ['c2'] });
    expect(held()).toEqual(['Other{1}', 'unlisted Board{1,2}']);
  });

  it('the same for one nobody worked on: an unlisted value is never taken for a half-made copy and removed', async () => {
    account[0] = project('c1', 'Board', [1, 2]);
    store.set('cfd-lab', JSON.stringify({ version: '0.0.0', activeProjectId: null, projectIds: [] }));
    refuse = (k, v) => k === 'cfd-lab' && (JSON.parse(v).projectIds as string[]).includes('c1');
    await keep();
    expect(held()).toEqual(['Other{1}', 'unlisted Board{1,2}']);
  });
});

describe('a version here that cannot be read', () => {
  it.each([
    ['not JSON', '{"id":"c1","name":"Bo'],
    ['JSON of an older version with no days', '{"id":"c1","name":"Board","_version":"0.1.0"}'],
    ['null', 'null'],
  ])('%s: left byte for byte, its colour too, and the rest go on', async (_what, text) => {
    account.push(project('c2', 'Other', [1]));
    await keep();
    store.set(`${KEY}c1`, text);
    store.set(LS_PROJECT_PREFS, JSON.stringify({ c1: { color: 'pink' } }));
    prefs = { c1: { color: 'teal' } };
    expect(await keep()).toEqual({ copied: ['c2'] });
    expect(store.get(`${KEY}c1`)).toBe(text);
    expect(JSON.parse(store.get(LS_PROJECT_PREFS)!)).toEqual({ c1: { color: 'pink' } });
    expect(listed()).toEqual(['c1', 'c2']);
    expect(log).toHaveBeenCalledWith(expect.stringMatching(/cannot be read/));
  });
});
