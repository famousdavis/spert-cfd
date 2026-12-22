// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/* eslint-disable sonarjs/cognitive-complexity -- the judge states, case by case, what a person may expect of a save. Cut
   smaller, each rule would be read apart from the exceptions that make it true. */
/**
 * One random sequence of a person, a collaborator, the network and React's
 * renders, over the real driver, judged at every write and whenever nothing is
 * unsent. The judge keeps its own account of what the person gave (`intents`)
 * and never looks into the driver. It holds the driver to this:
 *
 *  - nothing the person gave is lost without their being told (`lost`);
 *  - nothing is written that the person did not give (`altered`, `stale`, `replace`, `junk`);
 *  - after an unanswered attempt a collaborator's value stays (`late`);
 *  - a deletion never takes along a value this page never showed (`unseen`), and is made otherwise (`beaten`);
 *  - a count Add Row copied never replaces one that is there (`fill`);
 *  - what is named as not saved was not saved, and nobody else's fault is claimed (`false-name`, `own`);
 *  - the screen shows the account with the person's changes on it, and never steps back (`screen`, `back`, `revoked`);
 *  - a hold has what the screen shows, is there while anything is unsent, and goes with the last of it (`hold`, `note`);
 *  - every save is answered, and the queue comes to rest (`promise`, `never`, `stop`).
 */
import { vi } from 'vitest';
import { createFirestoreDriver } from '@/lib/firestore-driver';
import type { StorageDriver } from '@/lib/storage-driver';
import type { Project } from '@/types';
import { clone, holdKeys, newAccount, settle, type Account, type Outcome, type Raw, type Tx } from '../fake-account';
import { editBag, Editor, FIRST, type EditKind, type Event, type Scope } from './events';
import { changed, entityOf, inShort, isContent, isWhole, json, unreadable, valuesOf, type Values } from './values';

/** One value the person gave. */
interface Intent {
  /** What it takes the place of. */
  orig: unknown;
  last: unknown;
  given: unknown[];
  /** An attempt with it was never answered: it may be on the account. */
  out: boolean;
  landed: boolean;
  /** An attempt is carrying it. */
  fly: boolean;
  /** When it was last given, and first. */
  seq: number;
  born: number;
  /** A deletion of something the save that brought it was given up for: it may stand or not. */
  soft?: boolean;
  /** Copied by Add Row, not typed. */
  fill?: boolean;
  /** What attempts handed over for it. */
  sent: unknown[];
}

interface Import { want: Values; landed: boolean }

/** An attempt between its hand-over and its answer. */
interface Attempt { t: Tx; at: Map<string, unknown>; late: boolean; file: Import | null; seq: number }

class Fault extends Error {
  constructor(public kind: string, why: string) { super(why); }
}
export interface Failure { kind: string; why: string; trace: string[]; events: Event[] }

/** How often the rarer cases came up: 0 failures say nothing about a case that never came. */
export const met = {
  readsRefused: 0, stepsBack: 0, editsSkipped: 0, viewers: 0, accessLost: 0, accessLostDuringRead: 0,
  holds: 0, named: 0, unanswered: 0, contention: 0,
};

const START = Date.parse('2026-12-21T12:00:00Z');
const bad = (kind: string, why: string): never => { throw new Fault(kind, why); };
const atRest = (i: Intent) => i.last === i.orig && !i.out && !i.fly;

export class Sequence {
  readonly trace: string[] = [];
  readonly account: Account = newAccount();
  private readonly d = createFirestoreDriver('u', {} as never) as Required<StorageDriver>;
  private readonly editor = new Editor();
  private readonly bag: EditKind[];
  private clock = START;

  /** What the driver last gave the page, and what React has drawn of it. */
  private page!: Raw;
  private rendered!: Raw;
  /** The version of the account the page is built on, and its values. */
  private pageVersion = 0;
  private heard = valuesOf(FIRST);

  private readonly intents = new Map<string, Intent>();
  private file: Import | null = null;
  private seq = 0;
  /** Everything this page ever gave, by path. */
  private readonly everGiven = new Map<string, unknown[]>();
  /** What a deletion took along, as the person saw it. */
  private readonly seenWhenDeleted = new Map<string, unknown>();

  private att: Attempt | null = null;
  private handedOver: Intent[] = [];
  /** What the person had given when the attempt started: it may carry that, or what they gave since. */
  private start = { values: new Map<string, unknown>(), shown: new Map() as Values, seq: 0, empty: false };
  private lastWrite: Values = new Map();
  private late = false;
  /** A check of the account went unanswered and is to be tried again: what is given next is late, until a commit. */
  private lateKept = false;

  /** Who last changed a value on the account; and what a collaborator changed since all was last at rest. */
  private readonly lastBy = new Map<string, 'page' | 'other'>();
  private readonly others = new Set<string>();
  /** What the last commit judged, and the person has given again since: naming it is true. */
  private readonly judged = new Set<string>();
  /** Values whose save was given up; and entities an older render may still show or lack. */
  private readonly gaveUp = new Set<string>();
  private gaveAll = false;
  private readonly ghosts = new Set<string>();
  private ghostAll = false;
  private savesNamed = false;

  private readonly viewerFrom: number;
  private viewer = false;
  private revoked = false;
  private ownAnswer = false;
  private readRefused = false;
  /** The page's own version, while a refused read shows an older one. */
  private behind = 0;

  private promises = 0;
  private answered = 0;
  /** A fault found inside a callback of the driver's, thrown at the next check. */
  private fault: Fault | null = null;

  constructor(private readonly events: Event[], private readonly o: Scope) {
    this.bag = editBag(o.kinds.filter((k) => k !== 'replace' || o.replace));
    const becomesViewer = o.faults && !o.create && events.length > 1 && events[0][3] < 0.12;
    this.viewerFrom = becomesViewer ? Math.floor(events.length / 2) : -1;
    this.account.started = () => this.onStart();
    this.account.handedOver = (t) => this.onHandOver(t);
    this.d.onSaveLost((e) => {
      try {
        for (const what of e.what) this.onNamed(what, e.code);
      } catch (err) {
        this.fault ??= err as Fault;
      }
    });
  }

  async run(): Promise<Failure | null> {
    vi.clearAllTimers();
    vi.setSystemTime(this.clock);
    localStorage.clear();
    try {
      await this.open();
      for (const [i, e] of this.events.entries()) {
        if (i === this.viewerFrom) this.becomeViewer();
        await this.happen(e);
        this.check();
      }
      await this.wayOut();
      return null;
    } catch (err) {
      if (!(err instanceof Fault)) throw new Error(`the generator itself failed:\n${this.trace.join('\n')}`, { cause: err });
      return { kind: err.kind, why: err.message, trace: this.trace, events: this.events };
    } finally {
      this.d.cancelPendingSaves();
    }
  }

  private async open(): Promise<void> {
    const listen = () => this.d.onProjectChange('p', (p) => {
      if (!p) return;
      this.onScreen(p);
      this.page = p;
      if (!this.o.stale) this.rendered = p;
    });
    if (this.o.create) {
      const { owner: _owner, members: _members, updatedAt: _updatedAt, ...rest } = FIRST;
      const mine = { ...rest, id: 'p', workflow: rest.workflow.slice(0, 2), snapshots: rest.snapshots.slice(0, 2) };
      this.track(this.d.createProject(mine as unknown as Project));
      listen();
      this.page = { ...(await this.d.loadProject('p')) };
    } else {
      this.account.set(clone(FIRST));
      listen();
      const loading = this.d.loadProject('p');
      await settle();
      this.answerReads();
      await settle();
      this.page = (await loading)!;
    }
    this.rendered = this.page;
  }

  private answerReads(): void {
    for (const answer of this.account.reads.splice(0)) answer();
  }

  private track(p: Promise<unknown>): void {
    this.promises++;
    const back = () => { this.answered++; };
    p.then(back, back);
  }

  private becomeViewer(): void {
    this.viewer = true;
    met.viewers++;
    this.trace.push('the person is a viewer from here: whatever they commit is refused');
  }

  private unsent = () => this.d.isUnsent('p');
  private versionOf = (p: Raw | undefined) => this.account.versions.get(p?.updatedAt);
  private lastOf = (k: string) => this.intents.get(k)?.last;
  private deletes = (e: string) => this.intents.has(e) && this.lastOf(e) === undefined;
  private inEntity = (e: string) => [...this.intents].filter(([k]) => entityOf(k) === e);
  private clearIfAtRest(k: string, i: Intent): void { if (atRest(i)) this.intents.delete(k); }

  // ── What the page is given ──────────────────────────────

  /** On EVERY copy the driver gives. Its `updatedAt` says which version of the account it is built on. */
  private onScreen(p: Raw): void {
    const v = this.versionOf(p);
    if (v === undefined) return;
    if (this.readRefused && v < this.pageVersion) {
      // It cannot tell older from newer, and shows what the listener brought.
      this.trace.push(`    (a refused read shows version ${v}, behind this page's own ${this.pageVersion}, until the listener brings it)`);
      met.stepsBack++;
      this.behind = Math.max(this.behind, this.pageVersion);
      this.pageVersion = v;
    }
    if (this.revoked && !this.ownAnswer && v !== this.pageVersion) {
      this.fault ??= new Fault('revoked', `access is lost, and the screen went from version ${this.pageVersion} to version ${v}`);
    }
    if (v < this.pageVersion) {
      this.fault ??= new Fault('back', `the screen stepped back from version ${this.pageVersion} of the account to version ${v}: ${inShort(p)}`);
    }
    this.pageVersion = Math.max(v, this.pageVersion);
    this.heard = valuesOf(this.account.documents.get(v)!);
    if (this.file) return;
    const shown = valuesOf(p);
    for (const k of changed(shown, this.heard)) {
      if ([...this.intents.keys()].some((x) => entityOf(x) === entityOf(k))) continue;
      this.fault ??= new Fault('screen', `the screen shows ${k}=${json(shown.get(k))}; the version it is built on has ${json(this.heard.get(k))}, and the person gave nothing there`);
    }
  }

  // ── What the person gives ───────────────────────────────

  /** The person made `next` of `from`, a render that may be older than the page. */
  private give(from: Raw, next: Raw, filled = false): void {
    const f = valuesOf(from);
    const n = valuesOf(next);
    const page = valuesOf(this.page);
    const differ = changed(f, n);
    const entities = new Set(differ.map(entityOf));
    // A deletion a collaborator's change has beaten is on the screen again: the
    // person starts again from what they see.
    for (const e of entities) {
      if (!this.deletes(e) || !f.has(e) || !(n.has(e) || page.has(e))) continue;
      for (const [k, i] of this.inEntity(e)) {
        i.orig = i.last = f.get(k);
        i.landed = true;
        this.clearIfAtRest(k, i);
      }
    }
    this.noteWhatDeletionsSaw(f, n);
    for (const k of differ) this.giveValue(k, f.get(k), n.get(k), page.get(k), filled);
    for (const e of entities) {
      // Added here, never on the account as this page knows it, and deleted again: as if it never was.
      if (!f.has(e) || n.has(e) || this.intents.has(e) || this.heard.has(e)) continue;
      for (const [k, i] of this.inEntity(e)) if (!i.out) this.intents.delete(k);
    }
    for (const e of entities) {
      const i = this.intents.get(e);
      if (!i || i.last !== undefined || !n.has(e)) continue;
      i.last = true;
      i.seq = this.seq;
      this.clearIfAtRest(e, i);
    }
    for (const k of differ) if (isWhole(k)) for (const [, i] of this.inEntity(k)) i.seq = this.seq;
  }

  private noteWhatDeletionsSaw(from: Values, next: Values): void {
    const deleted = [...from].filter(([k]) => from.has(entityOf(k)) && !next.has(entityOf(k)));
    for (const [k] of deleted) this.seenWhenDeleted.delete(k);
    if (this.file) return;
    // The account's own value, on the screen when they deleted it.
    for (const [k, v] of deleted) if (this.heard.get(k) === v) this.seenWhenDeleted.set(k, v);
  }

  private giveValue(k: string, from: unknown, value: unknown, shown: unknown, filled: boolean): void {
    let i = this.intents.get(k);
    // Built on an older render, it gives what the page shows already: no change.
    if (!i && shown === value) return;
    // The account has what is on their screen: that is what they replace.
    if (i && !this.file && this.heard.get(k) === from) i.orig = from;
    if (i) {
      i.last = value;
      i.given.push(value);
      i.landed = false;
    } else {
      i = { orig: from, last: value, given: [value], out: false, landed: false, fly: false, seq: 0, born: this.seq + 1, sent: [] };
      this.intents.set(k, i);
    }
    this.everGiven.set(k, [...(this.everGiven.get(k) ?? []), value]);
    i.seq = ++this.seq;
    i.fill = filled && !isWhole(k);
    this.clearIfAtRest(k, i);
  }

  // ── An attempt ──────────────────────────────────────────

  private onStart(): void {
    this.start = {
      empty: !this.unsent(),
      seq: this.seq,
      shown: valuesOf(this.page),
      values: new Map([...this.intents].map(([k, i]) => [k, i.last])),
    };
  }

  /** What an attempt may write for a value: what the person had given when it started, or has given since. */
  private candidates(k: string): unknown[] {
    const i = this.intents.get(k);
    return [...(this.start.values.has(k) ? [this.start.values.get(k)] : []), ...(i ? [i.last] : [])];
  }

  /** The attempt has handed its writes over: check them against the account it read. */
  private onHandOver(t: Tx): void {
    const before = valuesOf(t.read!);
    const after = valuesOf(t.write!);
    this.att = {
      t, late: this.late, file: this.file, seq: this.seq,
      at: new Map([...this.intents].map(([k, i]) => [k, i.last])),
    };
    this.lastWrite = after;
    this.handedOver = [...this.intents].filter(([k, i]) => after.get(k) === i.last).map(([, i]) => i);
    for (const i of this.handedOver) i.sent.push(i.last);
    for (const [k, i] of this.intents) if (this.carries(after, k, i)) i.fly = true;
    if (!this.file) this.checkDeletionsMade(before, after);
    if (unreadable(t.read!) !== unreadable(t.write!)) bad('junk', 'a row or state CFD cannot read was changed');
    if (this.file) this.checkImport(after, this.file.want);
    else for (const k of changed(before, after)) this.checkWrite(k, before, after);
  }

  private carries(after: Values, k: string, i: Intent): boolean {
    if (after.get(k) !== i.last) return false;
    if (i.last !== undefined) return true;
    const e = entityOf(k);
    return after.has(e) ? !this.deletes(e) : isWhole(k) || this.deletes(e);
  }

  private checkDeletionsMade(before: Values, after: Values): void {
    for (const [e, i] of this.intents) {
      const given = isWhole(e) && i.last === undefined && !i.soft && this.start.values.has(e) && this.start.values.get(e) === undefined;
      if (!given || !before.has(e) || !after.has(e)) continue;
      const beaten = [...before].some(([k, v]) => entityOf(k) === e && isContent(k) && (
        this.gaveAll || this.gaveUp.has(k)
        || (this.lastBy.get(k) === 'other' && this.intents.get(k)?.orig !== v && this.seenWhenDeleted.get(k) !== v)
      ));
      if (!beaten) bad('beaten', `the deletion of ${e} was not made, and nobody else had changed anything in it`);
    }
  }

  private checkImport(after: Values, want: Values): void {
    for (const k of changed(after, want)) {
      if (this.intents.has(k) && after.get(k) === this.lastOf(k)) continue;
      if (this.deletes(entityOf(k))) continue;
      bad('replace', `a Replace wrote ${k}=${json(after.get(k))}; the file has ${json(want.get(k))}`);
    }
  }

  private checkWrite(k: string, before: Values, after: Values): void {
    const e = entityOf(k);
    if (k !== 'name' && after.has(e) && !before.has(e)) this.checkBroughtBack(k, e, after);
    else if (k !== 'name' && before.has(e) && !after.has(e)) this.checkDeleted(k, e, before);
    else this.checkValue(k, before.get(k), after.get(k), before.has(k));
  }

  private checkBroughtBack(k: string, e: string, after: Values): void {
    const v = after.get(k);
    const touched = this.candidates(e).length > 0;
    if (!touched && this.inEntity(e).every(([, i]) => atRest(i))) bad('altered', `wrote ${k}=${json(v)}, which this page never changed`);
    const shown = valuesOf(this.page).get(k);
    if (v !== shown && v !== this.start.shown.get(k)) bad('altered', `brought back ${k}=${json(v)}; the page showed ${json(shown)}`);
    if (this.late && !touched) bad('late', `after an unanswered attempt, brought back ${e}, which a collaborator deleted`);
  }

  private checkDeleted(k: string, e: string, before: Values): void {
    if (!this.candidates(e).includes(undefined)) bad('altered', `deleted ${e}, which this page never deleted`);
    if (!isContent(k)) return;
    const v = before.get(k);
    const i = this.intents.get(k);
    const known = (i && (i.orig === v || i.given.includes(v))) || this.everGiven.get(k)?.includes(v);
    if (!known) bad('unseen', `deleted ${e} though the account's ${k}=${json(v)} was never on this page`);
  }

  private checkValue(k: string, was: unknown, v: unknown, there: boolean): void {
    const i = this.intents.get(k);
    const wrote = `wrote ${k}=${json(v)} over ${json(was)}`;
    if (i?.fill && there && was !== i.orig && v === i.last && !i.given.includes(was)) bad('fill', `${wrote}: Add Row copied it`);
    const candidates = this.candidates(k);
    if (!candidates.length) bad('altered', `${wrote}; this page never changed it`);
    if (i && atRest(i)) bad('altered', `${wrote}; this page changed it and changed it back`);
    if (!candidates.includes(v)) bad('stale', `${wrote}; the person last gave ${json(candidates.at(-1))}`);
    if (this.late && i && was !== i.orig && !i.given.includes(was)) bad('late', `after an unanswered attempt, ${wrote}, a collaborator's`);
  }

  /** Refused: certainly not on the account. */
  private notLanded(): void {
    for (const i of this.handedOver) i.sent.pop();
    this.handedOver = [];
  }

  private attemptOver(): void {
    this.att = null;
    for (const [k, i] of this.intents) {
      i.fly = false;
      this.clearIfAtRest(k, i);
    }
  }

  /** A deletion an edit there beat. */
  private isBeaten(k: string, v: unknown, after: Values, at: Attempt['at']): boolean {
    const e = entityOf(k);
    return v === undefined && after.has(e) && at.has(e) && at.get(e) === undefined;
  }

  private onLanded(before: Raw): void {
    const { t, at, file } = this.att!;
    const after = valuesOf(t.write!);
    for (const k of changed(valuesOf(before), after)) if (at.get(k) === after.get(k)) this.lastBy.set(k, 'page'); // not what came back with a day it restored
    for (const [k, v] of at) {
      const i = this.intents.get(k);
      if (i && after.get(k) === v && i.last === v) i.landed = true;
    }
    if (file) file.landed = true;
  }

  private onUnanswered(): void {
    met.unanswered++;
    this.late = true;
    const { t, at } = this.att!;
    const after = valuesOf(t.write!);
    for (const [k, v] of at) {
      const i = this.intents.get(k);
      if (i && after.get(k) === v && !this.isBeaten(k, v, after, at)) i.out = true;
    }
    this.attemptOver();
  }

  private onAnswer(): void {
    const { t, at, seq, late, file } = this.att!;
    const after = valuesOf(t.write!);
    this.judged.clear();
    // This page has replaced it since: found again, it is someone else's.
    for (const k of at.keys()) if (after.get(k) !== this.seenWhenDeleted.get(k)) this.seenWhenDeleted.delete(k);
    this.late = this.lateKept = false;
    for (const [k, v] of at) {
      const i = this.intents.get(k);
      if (i && i.born <= seq) this.judge(k, v, i, { after, at, seq, late });
    }
    if (file === this.file) this.file = null;
    if (!this.file && t.wrote) for (const [k, i] of this.intents) if (after.get(k) === i.last) i.landed = true; // the account has it already
    this.attemptOver();
  }

  /** One value of an attempt that was answered. What is not settled here must have been named: `check` says so. */
  private judge(k: string, v: unknown, i: Intent, a: { after: Values; at: Attempt['at']; seq: number; late: boolean }): void {
    const found = a.after.get(k);
    if (i.fill && i.seq <= a.seq && a.after.has(entityOf(k)) && found !== v) {
      this.intents.delete(k); // a copied count gives way, and nobody is told
      return;
    }
    const beaten = this.isBeaten(k, v, a.after, a.at);
    if (beaten && this.o.stale) this.ghosts.add(entityOf(k)); // an older render does not show it back yet
    if (found === v && !beaten) {
      i.orig = v;
      i.out = false;
      i.given = [i.last];
    } else if (v === undefined && a.after.has(entityOf(k)) && !a.late) {
      if (i.seq <= a.seq) this.intents.delete(k); // an edit there beats the deletion, and nobody is told
      else i.out = false;
    } else if (i.seq > a.seq && found !== v) {
      // Judged, and given again since: what no attempt carried is an ordinary
      // change. This page's own value, found there, is what it replaces now.
      i.out = false;
      if (found !== i.last && i.sent.includes(found)) i.orig = found;
      i.given = [i.last];
      this.judged.add(k);
    }
    if (found === i.last) i.landed = true;
  }

  // ── What the driver names as not saved ──────────────────

  private onNamed(what: string, code: string): void {
    met.named++;
    this.trace.push(`    NAMED: ${what} (${code})`);
    if (what === 'the save') this.onGivenUp();
    else this.onBothChanged(what);
  }

  /** Given up: what the attempt carried. A hold already written stays on offer. */
  private onGivenUp(): void {
    if (this.att ? !this.att.t.wrote : this.start.empty) bad('false-name', '"the save" for an attempt that carried nothing');
    if (this.att) this.notLanded();
    this.savesNamed = true;
    const at = this.att?.at ?? this.start.values;
    const seq = this.att?.seq ?? this.start.seq;
    const file = !this.att || this.att.file === this.file ? this.file : null;
    for (const k of at.keys()) this.gaveUp.add(k);
    if (file) this.gaveAll = true;
    for (const [k, v] of at) {
      const i = this.intents.get(k);
      if (!i || i.born > seq) continue;
      if (i.out || this.rendered !== this.page) this.ghosts.add(entityOf(k));
      if (i.last === v && i.seq > seq && v === undefined) i.soft = true;
      else if (this.goesWithTheSave(k, v, i, at, seq)) this.intents.delete(k);
      else this.givenAgain(k, i, !!file);
    }
    if (file) this.importGivenUp(file);
  }

  /** Nothing in it was given since the attempt took it. */
  private goesWithTheSave(k: string, v: unknown, i: Intent, at: Attempt['at'], seq: number): boolean {
    const e = entityOf(k);
    if (i.last !== v) return false;
    if (!isWhole(k)) {
      if (i.seq > seq) return false; // given again since, even the same number: it stays, and is sent
      return !(this.deletes(e) && this.intents.get(e)!.seq > seq);
    }
    if (v === undefined) return true;
    const inside = this.inEntity(k).filter(([x]) => x !== k);
    if (inside.some(([x, y]) => y.last !== at.get(x) && (y.last !== y.orig || y.out))) return false;
    // A day or state ADDED here, not on the account as this page knows it and
    // touched there by nobody else, with a value given in it since, even the
    // same one: that value stays and is sent, so the day comes with it.
    const onlyHere = i.orig === undefined && !this.heard.has(k) && ![...this.others].some((x) => entityOf(x) === k);
    return !(onlyHere && inside.some(([, y]) => y.seq > seq && y.last !== undefined));
  }

  private givenAgain(k: string, i: Intent, importGone: boolean): void {
    i.fly = false;
    if (!i.out) i.given = [i.last];
    if (isWhole(k) && i.last !== undefined && i.orig === undefined) i.orig = this.heard.get(k);
    if (!importGone) this.clearIfAtRest(k, i);
  }

  /** The imported file goes; what was given on it since stands on the account as this page knows it. */
  private importGivenUp(file: Import): void {
    if (this.rendered !== this.page || file.landed) this.ghostAll = true;
    for (const [k, i] of this.intents) i.orig = this.heard.get(k);
    for (const [k, i] of [...this.intents]) {
      const e = entityOf(k);
      if (e === k || k === 'name' || i.last === i.orig || !file.want.has(e) || this.intents.has(e)) continue;
      this.intents.set(e, {
        orig: this.heard.get(e), last: true, given: [true], out: false, landed: false, fly: false, seq: this.seq, born: this.seq, sent: [],
      });
    }
    this.file = null;
  }

  private static pathNamed(what: string): string {
    const day = /^day (\S+)(?: (?!\()(\S+))?( \(deleted here\))?$/.exec(what);
    if (day) return `day/${day[1].slice(-2)}${day[2] ? `/${day[2]}` : ''}`;
    const state = /^state ([^.\s]+)(?:\.(\S+))?( \(deleted here\))?$/.exec(what);
    if (state) return `st/${state[1]}${state[2] ? `/${state[2]}` : ''}`;
    return what.replace('settings.', 'set/');
  }

  /** A value named: a collaborator's stands in its place, and the person's is not saved. */
  private onBothChanged(what: string): void {
    const named = Sequence.pathNamed(what);
    const e = entityOf(named);
    const hit = [...this.intents.keys()].filter((k) => k === named || (isWhole(named) && entityOf(k) === named));
    if (!hit.length) {
      if (isWhole(named) && this.account.doc && !this.lastWrite.has(named)) return;
      if (this.judged.has(named)) return;
      bad('false-name', `named ${what} as not saved, and the person has no unsaved change there`);
    }
    const stored = this.account.doc && valuesOf(this.account.doc).get(named);
    if (!isWhole(named) && stored === this.lastOf(named) && this.lastBy.get(named) === 'page') {
      bad('false-name', `named ${what} as not saved, and it is saved`);
    }
    const byOther = [...this.others].some((k) => k === named || entityOf(k) === named || (isWhole(k) && e === k));
    if (!this.ghostAll && !this.ghosts.has(e) && !byOther) {
      bad('own', `named ${what} as someone else's, and nobody else changed it: the person's own newest value (${json(this.lastOf(hit[0]))}) is dropped`);
    }
    for (const k of hit) this.intents.delete(k);
  }

  // ── Events ──────────────────────────────────────────────

  private async happen([what, a, b, c]: Event): Promise<void> {
    vi.setSystemTime(++this.clock);
    switch (what) {
      case 'edit': return this.edit(a, b, c);
      case 'other': return this.otherEdits(a, b, c);
      case 'timer': return this.timer();
      case 'land': return this.land();
      case 'step': return this.step(a);
      case 'read': return this.read();
      case 'deliver': return this.deliver(a < 0.3);
      case 'render':
        if (this.rendered !== this.page) this.trace.push('  the page renders');
        this.rendered = this.page;
        return;
      case 'hide':
        this.d.closeHold();
        this.checkHold();
        this.trace.push('  pagehide (the page lives on)');
    }
  }

  private async edit(a: number, b: number, c: number): Promise<void> {
    if (this.pageVersion < this.behind || (this.versionOf(this.rendered) ?? this.behind) < this.behind) {
      met.editsSkipped++; // the price of a refused read, not judged here: no edit is made on a screen it took back
      return;
    }
    const kind = this.bag[Math.floor(c * this.bag.length)];
    const from = this.rendered;
    if (kind === 'rename') return this.rename(from, a, b);
    if (kind === 'replace') return this.importWithReplace(from);
    const made = this.editor.edit(kind, a, b, from, 'p');
    if (!made) return;
    const [next, said] = made;
    this.trace.push(`page ${said}${this.o.stale && this.rendered !== this.page ? '  [built on an older render]' : ''}`);
    const how = kind === 'addRow' ? { filled: true } : undefined;
    const twice = Math.floor(a * 1000) % 4 === 0; // Enter, then the blur it causes
    if (twice) this.trace.push('    (the field commits twice)');
    this.give(from, next, !!how);
    const save = () => this.track(this.d.saveProject(next as Project, from as Project, how));
    save();
    await settle();
    // Not standing (a change back that shows the account's own): only a field
    // that commits an unchanged draft could send it again.
    const [f, n, page] = [from, next, this.page].map(valuesOf);
    if (twice && changed(f, n).every((k) => page.get(k) === n.get(k))) save();
    await settle();
    this.rendered = this.page;
    if (!this.unsent() && !this.account.tx && !vi.getTimerCount()) this.lateKept = false; // taken back, and nothing is asked: the driver rests
  }

  private async rename(from: Raw, a: number, b: number): Promise<void> {
    const name = this.editor.name(from.name, a, b, 'N');
    if (name === null) return;
    this.editor.remember(name);
    this.trace.push(`page renames to ${name}`);
    this.give(from, { ...from, name });
    this.track(this.d.renameProject('p', name, from.name));
    await settle();
    this.rendered = this.page;
  }

  private async importWithReplace(from: Raw): Promise<void> {
    if (!this.account.doc) return;
    const n = this.editor.fresh;
    const file = {
      ...from,
      name: `F${n()}`,
      snapshots: [{ date: '2026-12-01', counts: { s1: n() } }, { date: '2026-12-03', counts: { s2: n() } }],
      settings: { gridSortNewestFirst: false, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
    };
    this.trace.push(`page imports a file with Replace: ${inShort(file)}`);
    this.intents.clear();
    this.file = { want: valuesOf(file), landed: false };
    this.track(this.d.replaceProject(file as unknown as Project));
    await settle();
    this.rendered = this.page;
  }

  private otherEdits(a: number, b: number, c: number): void {
    const { doc } = this.account;
    if (!doc) return;
    const kind = this.bag[Math.floor(c * this.bag.length)];
    let made: [Raw, string] | null;
    if (kind === 'rename') {
      const name = this.editor.name(doc.name, a, b, 'M');
      made = name === null ? null : [{ ...doc, name }, `renames to ${name}`];
    } else {
      made = kind === 'replace' ? null : this.editor.edit(kind, a, b, doc, 'o');
    }
    if (!made) return;
    for (const k of changed(valuesOf(doc), valuesOf(made[0]))) {
      this.lastBy.set(k, 'other');
      this.others.add(k);
    }
    this.account.set(clone({ ...made[0], updatedAt: new Date(++this.clock).toISOString() }));
    this.trace.push(`collaborator ${made[1]}`);
  }

  private async timer(): Promise<void> {
    if (!vi.getTimerCount()) return;
    vi.advanceTimersToNextTimer();
    await settle();
    if (this.account.tx?.stage === 'read') this.trace.push('an attempt starts');
  }

  private async land(): Promise<void> {
    const create = this.account.creates.shift();
    if (!create) return;
    this.account.set({ ...create.data, members: { u: 'owner', o: 'editor' } });
    this.account.deliveries = [];
    create.resolve();
    await settle();
    this.trace.push('the create lands');
  }

  private async read(): Promise<void> {
    const answer = this.account.reads.shift();
    if (!answer) return;
    answer();
    await settle();
    this.trace.push('  a server read answers');
  }

  private async deliver(newestOnly: boolean): Promise<void> {
    const due = this.account.deliveries.length;
    if (!this.account.deliver(newestOnly)) return;
    await settle();
    this.trace.push(`  the listener hears ${due > 1 && newestOnly ? 'only the newest' : 'the account'}; screen ${inShort(this.page)}`);
  }

  private outcome(a: number, stage: Tx['stage']): Outcome {
    if (this.viewer && stage === 'commit') return 'refused';
    if (!this.o.faults) return 'ok';
    if (a < 0.12) return 'offline';
    if (a < 0.3) return 'lost-landed';
    if (a < 0.4) return 'lost';
    return a < 0.44 ? 'refused' : 'ok';
  }

  private async step(a: number): Promise<void> {
    const { tx } = this.account;
    if (!tx) return;
    const text = await this.stepWith(this.outcome(a, tx.stage), tx);
    this.trace.push(`  ${text}${/lands/i.test(text) ? `: ${inShort(this.account.doc!)}` : ''}`);
  }

  /** What the network does reaches the driver inside `account.step`, so the judge is told first. */
  private async stepWith(how: Outcome, tx: Tx): Promise<string> {
    const { stage } = tx;
    const contended = tx.ver !== this.account.ver;
    let givenUp = false;
    let readAlone = stage === 'read' && how === 'refused' && this.start.empty;
    if (stage === 'answer') {
      this.onAnswer();
    } else if (stage === 'read') {
      this.att = null;
      if (how === 'offline') {
        met.unanswered++;
        this.late = true;
        this.attemptOver();
      }
    } else if (how === 'offline' || how === 'lost') {
      this.onUnanswered();
    } else if (contended) {
      met.contention++;
      this.notLanded();
      this.attemptOver();
    } else if (how === 'refused') {
      givenUp = tx.wrote; // named by the driver: `onGivenUp`, with this attempt
      readAlone = !tx.wrote;
      if (readAlone) {
        this.judged.clear();
        this.notLanded();
        this.attemptOver();
      }
    } else {
      this.onLanded(this.account.doc!);
      if (how === 'lost-landed') this.onUnanswered();
    }
    this.readRefused = readAlone;
    if (readAlone) met.readsRefused++;
    const text = await this.account.step(how);
    this.readRefused = false;
    if (stage !== 'answer') this.keepLate(text);
    if (givenUp || (stage === 'read' && how === 'refused')) this.attemptOver();
    return text;
  }

  private keepLate(text: string): void {
    if (/refused (for good|\(permission)/.test(text)) {
      this.lateKept = false;
    } else if (/cannot reach|no answer|answer is lost|contention/.test(text) && !this.unsent()) {
      this.lateKept = vi.getTimerCount() > 0 && (this.lateKept || !/contention/.test(text));
    }
  }

  // ── Checks ──────────────────────────────────────────────

  private checkHold(ended = false): void {
    const keys = holdKeys();
    const live = [...this.intents].filter(([, i]) => !atRest(i) && !i.soft);
    if (!this.unsent()) {
      if (!ended && !this.savesNamed && keys.length) bad('hold', `nothing is unsent, and ${keys.length} hold is left`);
      return;
    }
    met.holds++;
    if (keys.length !== 1) bad('hold', `${keys.length} holds for unsent work`);
    const hold = JSON.parse(localStorage.getItem(keys[0])!);
    const held = valuesOf(hold.project);
    const page = valuesOf(this.page);
    for (const [k, i] of live) {
      if (held.get(k) === i.last || i.fill || (i.last === undefined && page.has(entityOf(k)))) continue;
      bad('hold', `the hold has ${k}=${json(held.get(k))}; the person last gave ${json(i.last)}`);
    }
    for (const k of changed(held, page)) bad('hold', `the hold has ${k}=${json(held.get(k))}; the screen shows ${json(page.get(k))}`);
    if (!hold.mayHaveLanded) return;
    const written = this.att?.t.write && valuesOf(this.att.t.write);
    if (live.some(([k, i]) => !i.out && !i.fill && written?.get(k) !== i.last)) bad('note', 'the hold says it may have landed, with a change no attempt carried');
    if (this.account.creates.length && live.length) bad('note', 'the hold of a new project says it may have landed, with an edit behind the create');
  }

  /** After every event. When nothing is unsent and nothing on the wire, everything given is on the account, or was told. */
  private check(): void {
    if (this.fault) throw this.fault;
    if (this.unsent() || this.account.tx || this.account.creates.length) return;
    const stored = valuesOf(this.account.doc!);
    for (const [k, i] of this.intents) {
      if (atRest(i) || i.soft || stored.get(k) === i.last) continue;
      const e = entityOf(k);
      if (i.landed && this.lastBy.get(k) === 'other') continue;
      if (i.landed && e !== k && !stored.has(e) && this.lastBy.get(e) === 'other') continue;
      bad('lost', `the person's ${k}=${json(i.last)} is not on the account (${json(stored.get(k))}) and nobody was told`);
    }
    if (this.file && !this.file.landed) bad('lost', 'a Replace never reached the account and nobody was told');
    this.intents.clear();
    this.file = null;
    if (!this.account.deliveries.length && this.rendered === this.page && (this.versionOf(this.page) ?? this.account.ver) === this.account.ver) {
      const page = valuesOf(this.page);
      for (const k of this.others) if (page.get(k) === stored.get(k)) this.others.delete(k);
      this.ghosts.clear();
      this.ghostAll = false;
      this.gaveUp.clear();
      this.gaveAll = false;
    }
    if (!vi.getTimerCount() && !this.lateKept) this.late = false;
  }

  // ── The way out ─────────────────────────────────────────

  private async wayOut(): Promise<void> {
    this.trace.push('— the network is good from here —');
    const last = this.events.at(-1)?.[1] ?? 0;
    if (this.o.faults && !this.o.create && last > 0.93) return this.loseAccess();
    if (this.o.holds && last < 0.3) return this.closePage();
    if (this.o.holds && last < 0.4) return this.endSession();
    await this.drain();
    const stored = valuesOf(this.account.doc!);
    const page = valuesOf(this.page);
    for (const k of changed(stored, page)) bad('screen', `the screen shows ${k}=${json(page.get(k))}; the account has ${json(stored.get(k))}`);
    this.checkAnswered();
    if (this.o.holds && holdKeys().length && !this.trace.some((x) => x.includes('NAMED'))) {
      bad('hold', 'everything is saved and a hold of it stays on offer');
    }
  }

  private checkAnswered(): void {
    if (this.promises !== this.answered) bad('promise', `${this.promises - this.answered} save promises never settled`);
  }

  /** The listener ends, and whatever is out or waits is refused. */
  private async loseAccess(): Promise<void> {
    const a = this.account;
    this.revoked = true;
    met.accessLost++;
    if (a.tx && !a.tx.wrote && !this.unsent()) met.accessLostDuringRead++;
    a.revoke();
    await settle();
    this.trace.push('access to the project is lost');
    for (let i = 0; i < 60 && (a.tx || vi.getTimerCount()); i++) {
      if (a.tx) {
        if (a.tx.stage === 'read') this.att = null;
        this.ownAnswer = a.tx.stage === 'answer';
        this.trace.push(`  ${await a.step(this.ownAnswer ? 'ok' : 'refused')}`);
        this.ownAnswer = false;
      } else {
        vi.advanceTimersToNextTimer();
        await settle();
      }
      if (this.fault) throw this.fault;
    }
    if (a.tx || vi.getTimerCount() || this.unsent()) bad('never', 'access is lost, and something still waits');
    this.checkAnswered();
  }

  private async closePage(): Promise<void> {
    this.d.closeHold();
    this.checkHold();
    this.trace.push('the page closes');
    this.d.cancelPendingSaves();
    vi.advanceTimersByTime(120_000);
    await settle();
  }

  private async endSession(): Promise<void> {
    this.d.endSession('keep');
    this.checkHold(true);
    const wasOut = !!this.account.tx;
    vi.advanceTimersByTime(120_000);
    await settle();
    if (!wasOut && this.account.tx) bad('stop', 'a transaction started after the ending');
  }

  /** Everything is answered and delivered, and the page renders. */
  private async drain(): Promise<void> {
    for (let i = 0; ; i++) {
      const next = this.nextToDrain();
      if (!next) break;
      if (i === 119) bad('never', 'the queue never settles');
      await this.happen([next, 0.9, 0, 0]);
      this.check();
    }
    await settle();
    if (this.unsent()) bad('never', 'something is unsent and nothing will send it');
    this.check();
    this.rendered = this.page;
  }

  private nextToDrain(): string | null {
    const a = this.account;
    if (a.creates.length) return 'land';
    if (a.reads.length) return 'read';
    if (a.tx) return 'step';
    if (a.deliveries.length && a.listener) return 'deliver';
    return vi.getTimerCount() ? 'timer' : null;
  }
}

/** Take events away while a failure of the same kind stays. */
export async function shortened(f: Failure, o: Scope): Promise<Failure> {
  let best = f;
  for (let again = true; again;) {
    again = false;
    for (let i = best.events.length - 1; i >= 0; i--) {
      const less = await new Sequence(best.events.toSpliced(i, 1), o).run();
      if (less?.kind !== best.kind || less.trace.length > best.trace.length) continue;
      best = less;
      again = true;
    }
  }
  return best;
}
