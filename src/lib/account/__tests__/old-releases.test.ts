// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.
// @vitest-environment jsdom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '@/types';
import { newWorld, person, settle, world, type Raw } from './fake-suite';
import { everything, loadPage } from './page-load';

vi.mock('firebase/firestore', async () => (await import('./fake-suite')).firestore);
vi.mock('firebase/auth', async () => (await import('./fake-suite')).authModule);
vi.mock('@/lib/firebase', async () => (await import('./fake-suite')).firebaseLib());

/**
 * T12: the storage every release from v0.1.0 to v0.26.1 left behind, captured
 * by running that release's own code (synthetic data).
 */
interface Fixture {
  release: string;
  state: string;
  localStorage: Record<string, string>;
  sessionStorage: Record<string, string>;
  upload?: Array<{ cloudId: string; name: string; changeLog: Raw[] }>;
}
const fixtures = Object.values(import.meta.glob<Fixture>('./t12/*.json', { eager: true, import: 'default' }));
const KEPT = /^(cfd-lab$|cfd-lab-project-|spertcfd-project-prefs$|spertcfd-kept-copies$|spert-theme$|spert_firstRun_seen$|spert_suppress_ls_warning$|spertcfd-workspace-id$)/;
const RETIRED = ['spertcfd-storage-mode', 'spertcfd-has-uploaded-to-cloud', 'spertcfd-invite-cloud-pending', 'spert_tos_write_pending'];
const kept = (all: Record<string, string>) => Object.fromEntries(Object.entries(all).filter(([k]) => KEPT.test(k)));
/** Showing a project brings its stored text up to this app's version, as every release did: that alone may differ. */
const content = (all: Record<string, string>) => Object.fromEntries(Object.entries(kept(all)).map(([k, v]) => {
  if (!k.startsWith('cfd-lab')) return [k, v];
  const { _version, version, ...rest } = JSON.parse(v);
  return [k, rest];
}));
const names = (f: Fixture) => (JSON.parse(f.localStorage['cfd-lab'] ?? '{"projectIds":[]}').projectIds as string[])
  .map((id) => JSON.parse(f.localStorage[`cfd-lab-project-${id}`]).name as string);

function install(f: Pick<Fixture, 'localStorage' | 'sessionStorage'>): void {
  newWorld();
  for (const [k, v] of Object.entries(f.localStorage)) localStorage.setItem(k, v);
  for (const [k, v] of Object.entries(f.sessionStorage)) sessionStorage.setItem(k, v);
}

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });

it('the fixtures are all here', () => expect(fixtures).toHaveLength(79));

describe.each(fixtures.map((f) => [`${f.release} ${f.state}`, f] as const))('%s', (_name, f) => {
  it('nobody signed in: the first load deletes nothing it recorded, and shows this browser’s projects', async () => {
    install(f);
    const page = await loadPage();
    const after = everything();
    expect(content(after)).toEqual(content(f.localStorage));
    for (const key of RETIRED) expect(after[key]).toBe(f.localStorage[key]);
    expect(after['spertcfd-acct:boot']).toBe('1');
    const mode = f.localStorage['spertcfd-storage-mode'];
    const accepted = 'spert_tos_accepted_version' in f.localStorage;
    expect(after['spertcfd-acct:oldMode']).toBe(mode === 'cloud' ? 'cloud' : accepted ? 'local-signed-in' : 'signed-out');
    expect(page.getSession().status).toBe('signedOut');
    expect(page.names()).toEqual(names(f));

    const later = await loadPage();
    for (const key of RETIRED) expect(everything()).not.toHaveProperty(key);
    expect(content(everything())).toEqual(content(f.localStorage));
    expect(later.names()).toEqual(names(f));
    const pointer = f.localStorage['spertcfd-active-project'];
    const listed = Object.keys(f.localStorage).includes(`cfd-lab-project-${pointer}`);
    expect(localStorage.getItem('spertcfd-active-project')).toBe(pointer && (listed || mode !== 'cloud') ? pointer : null);
  });

  it('somebody is signed in: neither place shows before auth answers, then the account’s, and nothing here changes', async () => {
    install(f);
    world().docs.set('users/u1', { tosVersion: '10-26-2026' });
    world().currentUser = person('u1');
    const hint = 'spert_tos_accepted_version' in f.localStorage || f.localStorage['spert_tos_write_pending'] === 'true';
    const page = await loadPage();
    expect(page.seen.statuses).toEqual(hint ? ['restoring', 'signedIn'] : ['signedOut', 'signedIn']);
    if (hint) expect([...page.seen.everShown]).toEqual([]);
    expect(page.names()).toEqual([]);
    if (hint) expect(kept(everything())).toEqual(kept(f.localStorage));
    else expect(content(everything())).toEqual(content(f.localStorage));
    const pointer = localStorage.getItem('spertcfd-active-project');
    if (pointer) expect(f.localStorage).toHaveProperty(`cfd-lab-project-${pointer}`);
  });
});

describe('a copy "Keep Local Copy" made', () => {
  const copies = fixtures.filter((f) => f.state.startsWith('5'));
  it('comes from every release that made them', () => expect(copies.length).toBeGreaterThan(8));

  it.each(copies.map((f) => [`${f.release} ${f.state}`, f] as const))('%s: shown signed out, and recognised signed in', async (_name, f) => {
    install(f);
    const ids = JSON.parse(localStorage.getItem('cfd-lab')!).projectIds as string[];
    const copy = JSON.parse(localStorage.getItem('cfd-lab-project-cloudP01')!) as Project & Raw;
    const { id: _id, ...stored } = copy;
    world().docs.set('spertcfd_projects/cloudP01', stored);
    world().docs.set('users/uidEditor02', { tosVersion: '10-26-2026' });
    const out = await loadPage();
    expect(out.names()).toContain(copy.name);
    world().currentUser = person('uidEditor02');
    const page = await loadPage();
    expect(page.names()).toEqual([copy.name]);
    // A second Keep over an edited copy left "X (copy)" beside it: that one is no copy of anything the account has.
    expect(page.getSession().candidates.map((c) => c.id)).toEqual(ids.filter((id) => id !== 'cloudP01'));
  });
});

describe('projects an earlier release uploaded, and left here', () => {
  const uploaded = fixtures.filter((f) => f.state === '3a-uploaded-kept');
  it('come from every release that did', () => expect(uploaded.length).toBeGreaterThan(6));

  it.each(uploaded.map((f) => [f.release, f] as const))('%s: recognised by the upload’s own log, and not offered', async (_name, f) => {
    install(f);
    const local = (JSON.parse(localStorage.getItem('cfd-lab')!).projectIds as string[]).map((id) => JSON.parse(localStorage.getItem(`cfd-lab-project-${id}`)!) as Raw);
    for (const { cloudId, name, changeLog } of f.upload!) {
      const { id: _id, ...work } = local.find((p) => p.name === name)!;
      world().docs.set(`spertcfd_projects/${cloudId}`, { ...work, owner: 'uidEditor02', members: { uidEditor02: 'owner' }, _changeLog: changeLog });
    }
    world().docs.set('users/uidEditor02', { tosVersion: '10-26-2026' });
    world().currentUser = person('uidEditor02');
    const page = await loadPage();
    expect(page.names().sort()).toEqual(f.upload!.map((u) => u.name).sort());
    expect(page.getSession().candidates.map((c) => c.name)).toEqual(names(f).filter((n) => !f.upload!.some((u) => u.name === n)));
  });
});

describe('what this app cannot read, or never listed', () => {
  const base = (release: string) => fixtures.find((f) => f.release === release && f.state === '1-signed-out-local')!;
  it.each(['v0.1.0', 'v0.13.1', 'v0.26.1'])('%s: byte-identical after a sign-in, a move of everything and a sign-out; never listed, counted or offered', async (release) => {
    const f = base(release);
    install(f);
    const good = JSON.parse(localStorage.getItem('cfd-lab')!);
    const one = localStorage.getItem(`cfd-lab-project-${good.projectIds[0]}`)!;
    const planted = {
      'cfd-lab-project-badjson': '{"name": "Broken',
      // An old version too: reading it must not rewrite it.
      'cfd-lab-project-badshape': JSON.stringify({ ...JSON.parse(one), id: 'badshape', name: 'No workflow', _version: '0.1.0', workflow: [] }),
      'cfd-lab-project-unlisted': JSON.stringify({ ...JSON.parse(one), id: 'unlisted', name: 'Never listed' }),
    };
    for (const [k, v] of Object.entries(planted)) localStorage.setItem(k, v);
    localStorage.setItem('cfd-lab', JSON.stringify({ ...good, projectIds: [...good.projectIds, 'badjson', 'badshape'] }));
    world().docs.set('users/u1', { tosVersion: '10-26-2026' });
    const signedOut = await loadPage();
    expect(signedOut.names()).toEqual(names(f));
    world().currentUser = person('u1');
    const page = await loadPage();
    const offered = page.getSession().candidates;
    expect(offered.map((c) => c.name).sort()).toEqual(names(f).sort());
    page.reviewCandidates();
    await page.moveTicked(offered.map((c) => c.id));
    expect(page.getSession().offer.result!.moved).toHaveLength(offered.length);
    await page.closeResult(false);
    await page.signOutByChoice();
    await settle();
    expect(page.getSession().status).toBe('signedOut');
    expect(page.names()).toEqual([]);
    const after = everything();
    for (const [k, v] of Object.entries(planted)) expect(after[k]).toBe(v);
    expect(world().projects().map((p) => p.name).sort()).toEqual(names(f).sort());
  });
});
