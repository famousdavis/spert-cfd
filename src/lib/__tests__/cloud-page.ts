// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** One page with one cloud project open: the real driver over the fake account. For the driver's unit tests. */
import { createFirestoreDriver } from '@/lib/firestore-driver';
import type { StorageDriver } from '@/lib/storage-driver';
import type { Project } from '@/types';
import { newAccount, settle, type Account, type Raw } from './fake-account';

export const days = (count: number) => [{ date: '2026-12-01', counts: { s1: count } }];

/** Shared by `o` with `u`, who has it open. */
export const storedProject = (): Raw => ({
  name: 'A',
  createdAt: 'x',
  updatedAt: '2026-12-01T00:00:00.000Z',
  workflow: [{ id: 's1', name: 'S1', color: '#111111', category: 'active', order: 0 }],
  snapshots: days(1),
  settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  owner: 'o',
  members: { o: 'owner', u: 'editor' },
});

export const countOf = (p: Raw | Project | null): number => (p as Raw).snapshots[0].counts.s1;
export const coded = (code: string) => Object.assign(new Error(code), { code });

/** What a save's caller has been answered so far. */
export interface Answer { v: string }
export function watch(p: Promise<unknown>): Answer {
  const answer = { v: 'pending' };
  p.then(() => { answer.v = 'resolved'; }, (err: { code?: string }) => { answer.v = `rejected:${err.code}`; });
  return answer;
}

export class CloudPage {
  readonly account: Account;
  readonly driver: Required<StorageDriver>;
  shown!: Project;
  /** Every name the listener gave, in order. */
  readonly seen: string[] = [];
  /** What the driver named as not saved, `code:what`. */
  readonly named: string[] = [];

  constructor(stored: Raw = storedProject(), uid = 'u') {
    this.account = newAccount();
    this.account.set(stored);
    this.driver = createFirestoreDriver(uid, {} as never) as Required<StorageDriver>;
    this.driver.onSaveLost((e) => this.named.push(`${e.code}:${e.what}`));
  }

  /** Open the listener; `heard`: and it has brought the account. */
  async open(heard = true): Promise<this> {
    this.driver.onProjectChange('p', (p) => {
      this.shown = p!;
      this.seen.push(p!.name);
    });
    if (heard) await this.hears();
    else this.account.deliveries = [];
    return this;
  }

  /** Load the project, the server answering at once. */
  async load(): Promise<Project> {
    const loading = this.driver.loadProject('p');
    await settle();
    for (const answer of this.account.reads.splice(0)) answer();
    this.shown = (await loading)!;
    return this.shown;
  }

  /** The listener hears what is due; `one`: only the next version of it. */
  async hears(one = false): Promise<void> {
    this.account.deliver(!one);
    await settle();
  }

  /** A collaborator changes these fields; the page has not heard of it yet. */
  collaborator(fields: Raw): void {
    this.account.change(fields, `2026-12-02T00:00:00.${String(++this.changes).padStart(3, '0')}Z`);
  }
  private changes = 0;

  /** The listener will never bring what is due now: it skips to the next version. */
  skipped(): void {
    this.account.deliveries = [];
  }

  /** The person makes `fields` of the project as they see it. */
  edits(fields: Partial<Project>, from: Project = this.shown): Answer {
    return watch(this.driver.saveProject({ ...from, ...fields }, from));
  }

  types(count: number): Answer {
    return this.edits({ snapshots: days(count) });
  }

  renames(name: string): Answer {
    return watch(this.driver.renameProject('p', name, this.shown.name));
  }

  /**
   * Every transaction is answered as it starts: by these codes, one each, then well.
   * `at-read:<code>`: it fails before its function runs. Returns when each started.
   */
  answers(codes: string[]): number[] {
    const at: number[] = [];
    this.account.started = () => {
      at.push(Date.now());
      const code = codes.shift() ?? '';
      void Promise.resolve().then(async () => {
        if (code.startsWith('at-read:')) return this.account.failWith(code.slice(8));
        await this.account.step('ok');
        return code ? this.account.failWith(code) : this.account.run();
      });
    };
    return at;
  }
}
