// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// The rules of the merged save, as pure functions: what the person changed, on the account's document as a collaborator
// left it, on time and after an unanswered attempt. Sequences are the generator's (`save-generator/`); these are the pairs.
import { describe, expect, it } from 'vitest';
import type { Project, Snapshot, WorkflowState } from '@/types';
import { applyChanges, givenUp, handedOver, noteChanges, type Change, type Changes, type Content } from '@/lib/changes';
import type { Raw } from './fake-account';

const state = (id: string, order = 0, more: Partial<WorkflowState> = {}): WorkflowState =>
  ({ id, name: id, color: '#111111', category: 'active', order, ...more });
const day = (d: string, counts: Record<string, number>): Snapshot => ({ date: `2026-12-${d}`, counts });
const settings: Project['settings'] = { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } };
const project = (snapshots: Snapshot[], workflow = [state('s1'), state('s2', 1)]): Content => ({ name: 'A', workflow, snapshots, settings });

const values = (counts: Raw) => Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(',');
const show = (raw: Raw) => [
  ...raw.snapshots.map((x: Raw) => `${x.date.slice(-2)}:${values(x.counts)}`),
  '|',
  ...raw.workflow.map((s: Raw) => (s.name === s.id ? s.id : `${s.id}(${s.name})`)),
].join(' ');
/** The changes in short: `path:was>v`. */
const said = (changes: Changes) =>
  [...changes.values()].map((c) => `${c.path.slice(1).join('.')}:${c.was}>${c.v}${c.filled ? ' filled' : ''}`).join(' ');
const asRaw = (content: Content) => content as unknown as Raw;
const applied = (account: Content, changes: Changes, options = {}) => applyChanges('p', asRaw(account), changes, options);

const D = day('01', { s1: 1, s2: 1 });
const E = day('02', { s1: 1 });

interface Pair {
  saw: Content;
  gave: Content;
  /** The account, as a collaborator left it. */
  account: Content;
  /** The result of a first attempt; nobody is told anything. */
  onTime: string;
  /** After an unanswered attempt, and what is named. */
  late: string;
  lost?: string;
  /** Add Row copied the counts. */
  filled?: boolean;
}

const pairs: Record<string, Pair> = {
  'set a count x delete the day': {
    saw: project([D, E]), gave: project([day('01', { s1: 5, s2: 1 }), E]), account: project([E]),
    onTime: '02:s1=1 01:s1=5,s2=1 | s1 s2', late: '02:s1=1 | s1 s2', lost: 'day 2026-12-01',
  },
  'delete the day x set a count': {
    saw: project([D, E]), gave: project([E]), account: project([day('01', { s1: 9, s2: 1 }), E]),
    onTime: '01:s1=9,s2=1 02:s1=1 | s1 s2', late: '01:s1=9,s2=1 02:s1=1 | s1 s2', lost: 'day 2026-12-01 (deleted here)',
  },
  'delete the day x nothing': {
    saw: project([D, E]), gave: project([E]), account: project([D, E]), onTime: '02:s1=1 | s1 s2', late: '02:s1=1 | s1 s2',
  },
  'delete the day x delete it': {
    saw: project([D, E]), gave: project([E]), account: project([E]), onTime: '02:s1=1 | s1 s2', late: '02:s1=1 | s1 s2',
  },
  'set one count x set another': {
    saw: project([D]), gave: project([day('01', { s1: 5, s2: 1 })]), account: project([day('01', { s1: 1, s2: 9 })]),
    onTime: '01:s1=5,s2=9 | s1 s2', late: '01:s1=5,s2=9 | s1 s2',
  },
  'set a count x set the same one': {
    saw: project([D]), gave: project([day('01', { s1: 5, s2: 1 })]), account: project([day('01', { s1: 9, s2: 1 })]),
    onTime: '01:s1=5,s2=1 | s1 s2', late: '01:s1=9,s2=1 | s1 s2', lost: 'day 2026-12-01 s1',
  },
  'add a day x add it': {
    saw: project([E]), gave: project([E, day('01', { s1: 5, s2: 0 })]), account: project([E, day('01', { s2: 9 })]),
    onTime: '02:s1=1 01:s2=0,s1=5 | s1 s2', late: '02:s1=1 01:s2=9,s1=5 | s1 s2', lost: 'day 2026-12-01 s2',
  },
  'add a day x add it, one count in both': {
    saw: project([E]), gave: project([E, day('01', { s1: 5 })]), account: project([E, day('01', { s1: 9 })]),
    onTime: '02:s1=1 01:s1=5 | s1 s2', late: '02:s1=1 01:s1=9 | s1 s2', lost: 'day 2026-12-01 s1',
  },
  'Add Row copies 5 and 0 x the same day with 9': {
    saw: project([E]), gave: project([E, day('01', { s1: 5, s2: 0 })]), account: project([E, day('01', { s2: 9 })]), filled: true,
    onTime: '02:s1=1 01:s2=9,s1=5 | s1 s2', late: '02:s1=1 01:s2=9,s1=5 | s1 s2',
  },
  'Add Row copies x the day has both counts': {
    saw: project([E]), gave: project([E, day('01', { s1: 5, s2: 6 })]), account: project([E, day('01', { s1: 25, s2: 37 })]), filled: true,
    onTime: '02:s1=1 01:s1=25,s2=37 | s1 s2', late: '02:s1=1 01:s1=25,s2=37 | s1 s2',
  },
  'Add Row copies x nothing': {
    saw: project([E]), gave: project([E, day('01', { s1: 5, s2: 6 })]), account: project([E]), filled: true,
    onTime: '02:s1=1 01:s1=5,s2=6 | s1 s2', late: '02:s1=1 01:s1=5,s2=6 | s1 s2',
  },
  'delete a state x a count for it': {
    saw: project([D]), gave: project([D], [state('s1')]), account: project([day('01', { s1: 1, s2: 9 })]),
    onTime: '01:s1=1,s2=9 | s1', late: '01:s1=1,s2=9 | s1',
  },
  'a count for a state x delete the state': {
    saw: project([D]), gave: project([day('01', { s1: 1, s2: 9 })]), account: project([D], [state('s1')]),
    onTime: '01:s1=1,s2=9 | s1', late: '01:s1=1,s2=9 | s1',
  },
  'delete a state x rename it': {
    saw: project([D]), gave: project([D], [state('s1')]), account: project([D], [state('s1'), state('s2', 1, { name: 'New' })]),
    onTime: '01:s1=1,s2=1 | s1 s2(New)', late: '01:s1=1,s2=1 | s1 s2(New)', lost: 'state s2 (deleted here)',
  },
  'rename a state x delete it': {
    saw: project([D]), gave: project([D], [state('s1'), state('s2', 1, { name: 'New' })]), account: project([D], [state('s1')]),
    onTime: '01:s1=1,s2=1 | s1 s2(New)', late: '01:s1=1,s2=1 | s1', lost: 'state s2',
  },
  'delete a state x delete another, which moves it': {
    saw: project([D]), gave: project([D], [state('s1')]), account: project([D], [state('s2', 0)]),
    onTime: '01:s1=1,s2=1 |', late: '01:s1=1,s2=1 |',
  },
};

describe('this page x a collaborator', () => {
  it.each(Object.entries(pairs))('%s', (_name, { saw, gave, account, onTime, late, lost, filled }) => {
    const changes: Changes = new Map();
    noteChanges(changes, saw, gave, { filled });
    const first = applied(account, changes, { shown: [gave] });
    expect([show(first.raw), first.lost]).toEqual([onTime, []]);
    const second = applied(account, changes, { late: true, shown: [gave] });
    expect([show(second.raw), second.lost.map((l) => l.label)]).toEqual([late, lost ? [lost] : []]);
  });
});

it('nothing else in the document is touched: rows, states and counts it cannot read, a class instance, two rows of one date', () => {
  class Stamp { constructor(public seconds: number, public nothing = undefined) {} }
  const odd = { date: 'not-a-date', at: new Stamp(5) };
  const account = {
    name: 'A',
    workflow: [{ id: 7, name: 'x' }, state('s1')],
    snapshots: [odd, { date: '2026-12-01', counts: { s1: 1, s2: 'many' }, note: 'kept' }, { date: '2026-12-01', counts: { s1: 1 } }],
    settings: { showWipWarnings: 'yes', extra: 1 },
    other: 'x',
  };
  const changes: Changes = new Map();
  noteChanges(changes, project([day('01', { s1: 1 })], [state('s1')]), project([day('01', { s1: 2 })], [state('s1')]));
  const { raw, fields } = applyChanges('p', account, changes);
  expect([...fields]).toEqual(['snapshots']);
  expect(raw.workflow).toBe(account.workflow);
  expect(raw.settings).toBe(account.settings);
  const [first, ...rows] = raw.snapshots as unknown[];
  expect(first).toBe(odd);
  expect(rows).toEqual([{ date: '2026-12-01', counts: { s1: 2, s2: 'many' }, note: 'kept' }, { date: '2026-12-01', counts: { s1: 2 } }]);
});

const FIRST = project([D]);
/** The person makes `to` of `from`, which is what is on the screen. */
const give = (c: Changes, from: Content, to: Content, given = {}) => noteChanges(c, from, to, { shown: from, ...given });
/** FIRST with a second day. */
const withDay = (counts: Record<string, number>) => project([D, day('02', counts)]);

describe('what counts as a change', () => {
  it('Enter commits twice; the second is no new change, for a change and for a change back', () => {
    const c: Changes = new Map();
    const to = project([day('01', { s1: 11, s2: 1 })]);
    give(c, FIRST, to);
    give(c, FIRST, to, { shown: to });
    expect(said(c)).toBe('2026-12-01.s1:1>11');
    give(c, to, FIRST);
    expect(said(c)).toBe('');
    give(c, to, FIRST, { shown: FIRST });
    expect(said(c)).toBe('');
  });

  it("a copied count edited afterwards is the person's, even to the copied number; over a count the account brought, it says what it replaced", () => {
    const c: Changes = new Map();
    const row = withDay({ s1: 1, s2: 0 });
    give(c, FIRST, row, { filled: true });
    expect(said(c)).toBe('2026-12-02:false>true 2026-12-02.s1:undefined>1 filled 2026-12-02.s2:undefined>0 filled');
    const theirs = withDay({ s1: 25, s2: 0 });
    give(c, theirs, row, { account: theirs });
    expect(said(c)).toContain('2026-12-02.s1:25>1');
    expect(said(c)).not.toContain('s1:25>1 filled');
    expect(show(applied(withDay({ s1: 25, s2: 7 }), c).raw)).toContain('02:s1=1,s2=7');
  });

  it('a day added and given up in part, then deleted, is gone with everything given in it', () => {
    const change = (path: string[], was: unknown, v: unknown): [string, Change] => [JSON.stringify(path), { path, was, v, sent: [] }];
    const c: Changes = new Map([change(['day', '2026-12-02'], false, true), change(['day', '2026-12-02', 's2'], undefined, 12)]);
    give(c, withDay({ s1: 1, s2: 12 }), FIRST);
    expect(said(c)).toBe('');
  });

  it("a day added here and not sent, a collaborator's same day arrives, the person deletes what they see: that day goes", () => {
    const mine = withDay({ s1: 11, s2: 0 });
    const theirs = withDay({ s1: 1, s2: 0 });
    const copied: Changes = new Map();
    give(copied, FIRST, mine, { filled: true });
    give(copied, theirs, FIRST, { account: theirs });
    expect(show(applied(theirs, copied, { shown: [FIRST] }).raw)).toBe('01:s1=1,s2=1 | s1 s2');
    // Typed: their 1 was never on the screen, so the day stays.
    const typed: Changes = new Map();
    give(typed, FIRST, mine);
    give(typed, mine, FIRST, { account: theirs });
    expect(show(applied(theirs, typed, { shown: [FIRST] }).raw)).toBe('01:s1=1,s2=1 02:s1=1,s2=0 | s1 s2');
    // Nobody else's: as if it never was.
    const own: Changes = new Map();
    give(own, FIRST, mine);
    give(own, mine, FIRST, { account: FIRST });
    expect(said(own)).toBe('');
  });

  it('the account has what is on their screen: that is what they replace', () => {
    const eleven = project([day('01', { s1: 11, s2: 1 })]);
    // They typed 11; a collaborator's 11 arrives; they go back to 1.
    const c: Changes = new Map();
    give(c, FIRST, eleven);
    give(c, eleven, FIRST, { account: eleven });
    expect(said(c)).toBe('2026-12-01.s1:11>1');
    expect(show(applied(eleven, c, { late: true }).raw)).toContain('s1=1,');
    const d: Changes = new Map();
    give(d, FIRST, eleven);
    give(d, eleven, project([]), { account: eleven });
    expect(show(applied(eleven, d).raw)).toBe('| s1 s2');
  });

  it('a day deleted, then a count in it changed on the same old render: the count is the later wish, so the day stays with it', () => {
    const two = withDay({ s1: 1 });
    const five = withDay({ s1: 5 });
    const c: Changes = new Map();
    give(c, two, FIRST, { account: two });
    give(c, two, five, { shown: FIRST, account: two });
    for (const late of [false, true]) {
      const r = applied(two, c, { late, shown: [FIRST, five] });
      expect([show(r.raw), r.lost]).toEqual(['01:s1=1,s2=1 02:s1=5 | s1 s2', []]);
    }
  });
});

describe('what an attempt handed over', () => {
  /** Add Row copied 1 and 0; meanwhile the screen has `s1` from a collaborator, whose day is gone again. */
  function copiedOver(s1: number) {
    const c: Changes = new Map();
    give(c, FIRST, withDay({ s1: 1, s2: 0 }), { filled: true });
    const on = withDay({ s1, s2: 0 });
    const result = applied(FIRST, c, { shown: [on] });
    handedOver(new Map(c), result, on);
    return { c, on, result };
  }

  it("a day brought back has the count of the screen, not the copied one, and ours is not said to be written", () => {
    const { c, result } = copiedOver(12);
    expect(show(result.raw)).toContain('02:s1=12,s2=0');
    expect([...c.values()].map((x) => [x.v, x.sent])).toEqual([[true, [true]], [12, [12]], [0, [0]]]);
  });

  it('deleted before the answer, that day is deleted there', () => {
    const { c, on } = copiedOver(11);
    give(c, on, FIRST, { account: FIRST });
    const r = applied(on, c);
    expect([show(r.raw), r.lost]).toEqual(['01:s1=1,s2=1 | s1 s2', []]);
  });

  it('the copied count never replaces it, on the retry or on the screen', () => {
    const { c, on } = copiedOver(11);
    expect(show(applied(on, c, { late: true, shown: [on] }).raw)).toContain('02:s1=11,s2=0');
  });

  it('a copied count is never named, whatever the account did there', () => {
    const path = ['day', '2026-12-01', 's2'];
    const c: Changes = new Map([[JSON.stringify(path), { path, was: 1, v: 0, sent: [], filled: true }]]);
    const r = applied(project([day('01', { s1: 13 })]), c, { late: true });
    expect(r.lost).toEqual([]);
    expect(show(r.raw)).toContain('01:s1=13,s2=0');
  });

  it('a day added here may be on the account from an unanswered attempt; a later one is refused; deleted then, it is deleted there', () => {
    const one = withDay({ s1: 1 });
    const typed = withDay({ s1: 11 });
    const c: Changes = new Map();
    noteChanges(c, FIRST, one);
    for (const x of c.values()) x.sent.push(x.v); // sent and never answered; it landed
    const carried = new Map(c);
    noteChanges(c, one, typed);
    givenUp('p', c, carried, asRaw(FIRST));
    give(c, typed, FIRST, { account: FIRST });
    expect(show(applied(one, c, { late: true }).raw)).toBe('01:s1=1,s2=1 | s1 s2');
  });
});
