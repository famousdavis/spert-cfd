// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** What the generator can have a person, a collaborator, the network and React do, and the random choice of it. */
import type { Raw } from '../fake-account';

/** An event, and three numbers in [0, 1) that settle its details. */
export type Event = [what: string, a: number, b: number, c: number];

export interface Scope {
  /** React renders later than the driver gives: edits are made on an older render. */
  stale: boolean;
  /** Attempts fail in every way there is. */
  faults: boolean;
  /** Imports with Replace. */
  replace: boolean;
  /** The project is new: its create is still on its way. */
  create: boolean;
  /** Closes and endings. */
  holds: boolean;
  kinds: EditKind[];
}

const WEIGHTS = {
  count: 8, back: 4, rename: 3, addDay: 2, addRow: 2, delDay: 2, setting: 1,
  stName: 1, stDel: 1, stAdd: 1, stWip: 1, replace: 1,
};
export type EditKind = keyof typeof WEIGHTS;
export const ALL_KINDS = Object.keys(WEIGHTS) as EditKind[];

const repeated = <T,>(weights: Array<[T, number]>): T[] => weights.flatMap(([x, n]) => Array<T>(n).fill(x));
export const editBag = (kinds: EditKind[]): EditKind[] => repeated(kinds.map((k) => [k, WEIGHTS[k]]));

/** The same numbers for the same seed, always (mulberry32). */
export function randomFrom(seed: number): () => number {
  let s = seed;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sequence `i` of `seed`: 6 to 39 events. */
export function sequenceOf(seed: number, i: number, o: Scope): Event[] {
  const random = randomFrom(seed * 1_000_003 + i);
  const length = 6 + Math.floor(random() * 34);
  const bag = repeated<string>([
    ['edit', 8], ['other', 5], ['timer', 5], ['step', 10], ['deliver', 5], ['read', 2],
    ['render', o.stale ? 6 : 0], ['hide', o.holds ? 1 : 0], ['land', o.create ? 2 : 0],
  ]);
  return Array.from({ length }, () => [bag[Math.floor(random() * bag.length)], random(), random(), random()]);
}

const DAYS = ['01', '02', '03'];

export const FIRST: Raw = {
  name: 'A',
  createdAt: 'x',
  workflow: [
    { id: 's1', name: 'S1', color: '#111111', category: 'active', order: 0 },
    { id: 's2', name: 'S2', color: '#222222', category: 'done', order: 1 },
    { id: 'junk', name: 7 },
  ],
  snapshots: [
    { date: '2026-12-01', counts: { s1: 1, s2: 1 } },
    { date: '2026-12-02', counts: { s1: 1 } },
    { date: 'junk', counts: { s1: 3 } },
  ],
  settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  owner: 'u',
  members: { u: 'owner', o: 'editor' },
  updatedAt: '2026-01-01T00:00:00.000Z',
  _version: '1',
};

type Edit = [project: Raw, said: string] | null;

/** Makes edits of a project as the page makes them: a new object, what did not change shared with the old one. */
export class Editor {
  private uniq = 10;
  private names = ['A'];
  /** Counts of state s1 anyone gave: a change back takes one of them. */
  private given: number[] = [1];
  fresh = () => ++this.uniq;

  /** A new name, or one used before. Null: the name it has. */
  name(current: string, a: number, b: number, initial: string): string | null {
    const name = b < 0.4 ? this.names[Math.floor(a * this.names.length)] : initial + this.fresh();
    return name === current ? null : name;
  }
  remember(name: string): void {
    if (!this.names.includes(name)) this.names.push(name);
  }

  edit(kind: EditKind, a: number, b: number, from: Raw, who: string): Edit {
    if (kind === 'setting') return this.setting(b, from);
    if (kind.startsWith('st')) return this.state(kind, a, b, from, who);
    return this.day(kind, a, b, from);
  }

  private day(kind: EditKind, a: number, b: number, from: Raw): Edit {
    const date = `2026-12-${DAYS[Math.floor(a * 3)]}`;
    const row = from.snapshots.find((x: Raw) => x.date === date);
    const adds = kind === 'addDay' || kind === 'addRow';
    if (adds === !!row) return null;
    const day = date.slice(-2);
    const withRows = (snapshots: Raw[], said: string): Edit => [{ ...from, snapshots }, said];
    if (kind === 'delDay') return withRows(from.snapshots.filter((x: Raw) => x !== row), `deletes day ${day}`);
    if (kind === 'addDay') {
      const n = b < 0.3 ? 1 : this.fresh();
      return withRows([...from.snapshots, { date, counts: { s1: n, s2: 0 } }], `adds day ${day} s1=${n}`);
    }
    if (kind === 'addRow') {
      const counts = copiedCounts(from, date);
      return withRows([...from.snapshots, { date, counts }], `adds a row for day ${day} (copied: s1=${counts.s1} s2=${counts.s2})`);
    }
    const [state, n] = this.count(kind, b);
    if ((row.counts[state] ?? 0) === n) return null;
    if (kind === 'count' && state === 's1' && n) this.given.push(n);
    const counts = { ...row.counts, [state]: n };
    return withRows(from.snapshots.map((x: Raw) => (x === row ? { ...x, counts } : x)), `${day}/${state}=${n}`);
  }

  private count(kind: EditKind, b: number): [state: string, n: number] {
    if (kind === 'back') return ['s1', this.given[Math.floor(b * this.given.length)]];
    return [b < 0.7 ? 's1' : 's2', b > 0.65 && b < 0.7 ? 0 : this.fresh()];
  }

  private setting(b: number, from: Raw): Edit {
    let patch: Raw = { gridSortNewestFirst: !from.settings.gridSortNewestFirst };
    if (b >= 0.5) patch = { metricsPeriod: b < 0.6 ? { kind: 'all' } : { kind: 'days', value: this.fresh() } };
    const settings = { ...from.settings, ...patch };
    if (JSON.stringify(settings) === JSON.stringify(from.settings)) return null;
    return [{ ...from, settings }, `settings ${JSON.stringify(patch)}`];
  }

  private state(kind: EditKind, a: number, b: number, from: Raw, who: string): Edit {
    const states = (from.workflow as Raw[]).filter((s) => s.id !== 'junk');
    const t = states[Math.floor(a * states.length)];
    const withStates = (workflow: Raw[], said: string): Edit => [{ ...from, workflow }, said];
    const patched = (patch: Raw) => from.workflow.map((x: Raw) => (x === t ? { ...x, ...patch } : x));
    if (kind === 'stAdd') {
      const id = who + this.fresh();
      return withStates([...from.workflow, { id, name: id, color: '#333333', category: 'active', order: states.length }], `adds state ${id}`);
    }
    if (kind === 'stDel') {
      if (states.length < 2) return null;
      let order = 0;
      const left = from.workflow.filter((x: Raw) => x !== t).map((x: Raw) => (x.id === 'junk' ? x : { ...x, order: order++ }));
      return withStates(left, `deletes state ${t.id}`);
    }
    if (!t) return null;
    if (kind === 'stName') {
      const name = `S${this.fresh()}`;
      return withStates(patched({ name }), `state ${t.id} name=${name}`);
    }
    const wipLimit = b < 0.4 ? undefined : this.fresh();
    if (t.wipLimit === wipLimit) return null;
    return withStates(patched({ wipLimit }), `state ${t.id} wip=${wipLimit}`);
  }
}

/** Add Row: the counts of the last day before it. */
function copiedCounts(from: Raw, date: string): { s1: number; s2: number } {
  const before = from.snapshots
    .filter((x: Raw) => x.date !== 'junk' && x.date <= date)
    .sort((x: Raw, y: Raw) => (x.date < y.date ? -1 : 1))
    .at(-1);
  return { s1: before?.counts.s1 ?? 0, s2: before?.counts.s2 ?? 0 };
}
