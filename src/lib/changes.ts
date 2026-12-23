// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What a person changed in a project, value by value (v0.27.0).
 *
 * The cloud driver's save queue holds these, never project objects. A save reads
 * the account's document in a transaction, applies them to it, and writes. So a
 * value nobody changed here is never written differently from the read, and a
 * row or state `cloud-load-guards` sets aside is never touched, by construction.
 * Pure functions: no clock, no network, no state.
 *
 * One change per VALUE, keyed by its path:
 *   ['name'] · ['settings', field] · ['state', id] (there or not) ·
 *   ['state', id, field] · ['day', date] (there or not) ·
 *   ['day', date, stateId] (one count) · ['file'] (an import's Replace: all of it)
 *
 * ⚠️ Every line here answers a sequence that lost, reverted or misnamed a value.
 * `save-generator/` runs the driver over 200,000 of them: run it after any edit.
 */
import type { Project, Snapshot, WorkflowState } from '@/types';
import { stripUndefined } from './firestore-helpers';
import {
  cloudProjectData,
  cloudSettings,
  cloudSnapshots,
  cloudText,
  cloudWorkflow,
} from './cloud-load-guards';

export type Raw = Record<string, unknown>;
export type Path = readonly string[];
export type Content = Pick<Project, 'name' | 'workflow' | 'snapshots' | 'settings'>;

export interface Change {
  path: Path;
  /** What the person saw there before they changed it; once a save of it commits, the value that save wrote. */
  was: unknown;
  /** What they gave it last. For ['state', id] and ['day', date]: whether it is there. */
  v: unknown;
  /** Values an attempt handed over and that may be on the account: this page's own, if found there. */
  sent: unknown[];
  /** A count Add Row copied: the page's, not the person's, until they edit it. It never replaces one the account has. */
  filled?: boolean;
}
export type Changes = Map<string, Change>;

// ── Values and paths ────────────────────────────────────

const isRec = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);

/** The value with its keys in order and its undefined fields gone, so two equal ones print alike. */
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (!isRec(v)) return v;
  return Object.fromEntries(
    Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => [k, canon(x)]),
  );
}

export const same = (a: unknown, b: unknown): boolean =>
  a === b || JSON.stringify(canon(a)) === JSON.stringify(canon(b));

const keyOf = (path: Path): string => JSON.stringify(path);
const FILE: Path = ['file'];
const FILE_KEY = keyOf(FILE);

/** The day or state a path belongs to; undefined for the name, a setting or a file. */
const entityOf = (path: Path): string | undefined =>
  path[0] === 'day' || path[0] === 'state' ? keyOf(path.slice(0, 2)) : undefined;

type EntityKind = 'state' | 'day';
type Row = WorkflowState | Snapshot;

/** Days and states are handled alike: where each list stands, what names a row, and which values it holds. */
interface EntityList {
  field: 'workflow' | 'snapshots';
  id: (row: Row) => string;
  values: (row: Row) => Raw;
  /** One stored row as the app reads it, or nothing when it cannot. */
  read: (stored: unknown, projectId: string) => Row | undefined;
}
const KINDS: Record<EntityKind, EntityList> = {
  state: {
    field: 'workflow',
    id: (row) => (row as WorkflowState).id,
    values: (row) => {
      const { id: _id, ...fields } = row as WorkflowState;
      return { ...fields };
    },
    read: (stored, projectId) => cloudWorkflow([stored], projectId)[0],
  },
  day: {
    field: 'snapshots',
    id: (row) => (row as Snapshot).date,
    values: (row) => (row as Snapshot).counts as Raw,
    read: (stored, projectId) => cloudSnapshots([stored], projectId)[0],
  },
};

/** What a project holds at a path. A file is compared with nothing. */
function valueAt(content: Content, [kind, id, field]: Path): unknown {
  if (kind === 'file') return undefined;
  if (kind === 'name') return content.name;
  if (kind === 'settings') return (content.settings as unknown as Raw)[id];
  const list = KINDS[kind as EntityKind];
  const row = (content[list.field] as Row[]).find((r) => list.id(r) === id);
  if (field === undefined) return !!row;
  return row && list.values(row)[field];
}

// ── Noting what the person gave ─────────────────────────

/** What the caller knows: the screen now, the account as last heard, and whether the page, not the person, gave the counts. */
interface Given {
  shown?: Content;
  account?: Content;
  filled?: boolean;
}

/** Drop every change to one day or state, or to one value. */
function forget(changes: Changes, key: string): void {
  for (const [k, c] of changes) if (k === key || entityOf(c.path) === key) changes.delete(k);
}

/** Whether a value given is one that already stands, as a change or on the screen: then it is no new change. */
function stands(old: Change | undefined, path: Path, v: unknown, { shown, filled }: Given): boolean {
  // Typed over a copied count, even the same number is the person's from now on.
  if (old) return same(old.v, v) && (!!filled || !old.filled);
  return !!shown && same(valueAt(shown, path), v);
}

/** Note one value given. One changed back before any attempt handed it over is no change. */
function noteValue(changes: Changes, path: Path, was: unknown, v: unknown, given: Given = {}): void {
  if (same(was, v)) return;
  const key = keyOf(path);
  const old = changes.get(key);
  if (stands(old, path, v, given)) return;
  // The account has what is on their screen: that is what they replace.
  const known = given.account && same(valueAt(given.account, path), was);
  // Always a new object: an attempt that is out knows its own by identity.
  const c: Change = { path, was: old && !known ? old.was : was, v, sent: old?.sent ?? [], filled: given.filled };
  if (!c.sent.length && same(c.was, v)) changes.delete(key);
  else changes.set(key, c);
}

/** Every key of either. */
const eitherKey = (a: Raw, b: Raw): Set<string> => new Set([...Object.keys(a), ...Object.keys(b)]);

/**
 * A day or state deleted here is on the person's screen again: someone else's
 * change to it beat the deletion. Its changes start again from what they see.
 */
function startAgain(changes: Changes, entity: string, seen: Raw): void {
  for (const [k, { path, sent }] of [...changes]) {
    if (entityOf(path) !== entity) continue;
    const now = k === entity || seen[path[2]];
    // A new change, not the old one altered: an attempt that is out judges the old one.
    if (sent.length) changes.set(k, { path, was: now, v: now, sent });
    else changes.delete(k);
  }
}

/** Note what changed in one day or state: `f` as it was on the screen, `t` as the person made it. */
function noteRow(changes: Changes, kind: EntityKind, id: string, f: Row | undefined, t: Row | undefined, given: Given): void {
  const { values } = KINDS[kind];
  const path = [kind, id];
  const entity = keyOf(path);
  const before = f ? values(f) : {};
  const after = t ? values(t) : {};
  const back = f && changes.get(entity)?.v === false && (t || !given.shown || valueAt(given.shown, path));
  if (back) startAgain(changes, entity, before);

  noteValue(changes, path, !!f, !!t, { shown: given.shown, account: given.account });
  // Added here and deleted again, never sent: as if it never was.
  if (!t && !changes.has(entity)) {
    forget(changes, entity);
    return;
  }
  for (const k of eitherKey(before, after)) {
    noteValue(changes, [kind, id, k], before[k], after[k], { ...given, filled: given.filled && !f });
  }
}

/**
 * Note what the person changed: `to` is what they made of `from`, the object
 * their edit was built on (what was on their screen). Never compare with a newer
 * copy: a delivery between a render and an edit would read as their change.
 */
export function noteChanges(changes: Changes, from: Content, to: Content, given: Given = {}): void {
  // Under a file the account is not what they see.
  const known: Given = { ...given, account: changes.has(FILE_KEY) ? undefined : given.account };
  const unfilled: Given = { ...known, filled: undefined };
  noteValue(changes, ['name'], from.name, to.name, unfilled);
  const before = from.settings as unknown as Raw;
  const after = to.settings as unknown as Raw;
  for (const f of eitherKey(before, after)) noteValue(changes, ['settings', f], before[f], after[f], unfilled);

  for (const kind of ['state', 'day'] as const) {
    const { field, id } = KINDS[kind];
    const rowsById = (content: Content) => new Map((content[field] as Row[]).map((row) => [id(row), row]));
    const f = rowsById(from);
    const t = rowsById(to);
    for (const i of new Set([...f.keys(), ...t.keys()])) {
      if (!same(f.get(i), t.get(i))) noteRow(changes, kind, i, f.get(i), t.get(i), known);
    }
  }
}

/** Note a rename: `from` is the name the person saw. */
export function noteName(changes: Changes, from: string, to: string, given: Given = {}): void {
  noteValue(changes, ['name'], from, to, { shown: given.shown, account: changes.has(FILE_KEY) ? undefined : given.account });
}

/** An import's Replace: the file takes the place of everything, whole, this page's unsent changes included. */
export function noteFile(changes: Changes, { name, workflow, snapshots, settings }: Content): void {
  changes.clear();
  changes.set(FILE_KEY, { path: FILE, was: undefined, v: stripUndefined({ name, workflow, snapshots, settings }), sent: [] });
}

/** A value changed back while an attempt was out that is certainly not on the account is no change after all. */
export function dropChangedBack(changes: Changes): void {
  for (const [k, c] of changes) {
    if (!c.sent.length && k !== FILE_KEY && same(c.was, c.v)) changes.delete(k);
  }
}

// ── Applying them to a document ─────────────────────────

/** A change lost to someone else's: the path (of a whole day or state, or one value) and its name in the driver's record. */
interface Lost {
  path: Path;
  label: string;
}

export interface Applied {
  raw: Raw;
  /** The document fields a change touched: the only ones to write. */
  fields: Set<string>;
  /** Changes not in `raw`: the account's value stays (keys). */
  notTaken: Set<string>;
  /** Of those, what the person is told of. */
  lost: Lost[];
}

export interface ApplyOptions {
  /** This attempt follows one that went unanswered: a collaborator's value then stays. */
  late?: boolean;
  /** Where a day or state the account does not have is taken from: this page's screen, then the object just given. */
  shown?: Array<Content | undefined>;
}

function labelOf(path: Path): string {
  if (path[0] === 'settings') return `settings.${path[1]}`;
  if (path[0] === 'state') return `state ${path.slice(1).join('.')}`;
  return path.join(' ');
}

/** Whether a value on the account is one this page saw, gives now, or may have sent. */
const isOwn = (c: Change, value: unknown): boolean => [c.was, c.v, ...c.sent].some((x) => same(x, value));

/** One application, as it goes. */
class Application implements Applied {
  readonly fields = new Set<string>();
  readonly notTaken = new Set<string>();
  readonly lost: Lost[] = [];
  raw: Raw;

  constructor(readonly id: string, account: Raw, readonly late: boolean, readonly shown: Array<Content | undefined>) {
    this.raw = { ...account };
  }

  /** The account's value stays. Late, the person is told. */
  lose(cs: Change[], path: Path, note = ''): void {
    for (const c of cs) this.notTaken.add(keyOf(c.path));
    if (this.late) this.lost.push({ path, label: labelOf(path) + note });
  }

  /** Late, a value this page neither saw nor sent is someone else's, and stays. */
  foreign(c: Change, value: unknown): boolean {
    return this.late && !isOwn(c, value);
  }

  write(field: string, value: unknown): void {
    this.raw[field] = value;
    this.fields.add(field);
  }

  list(field: string): unknown[] {
    const stored = this.raw[field];
    return Array.isArray(stored) ? stored : [];
  }

  settings(): Raw {
    return isRec(this.raw.settings) ? this.raw.settings : {};
  }
}

/**
 * The file takes the place of everything. Rows and states this app cannot read,
 * and a setting the file does not have, are carried through.
 */
function applyFile(app: Application, file: Content): void {
  const unread = (kind: EntityKind) => app.list(KINDS[kind].field).filter((x) => !KINDS[kind].read(x, app.id));
  app.write('name', file.name);
  app.write('settings', { ...app.settings(), ...file.settings });
  app.write('workflow', [...file.workflow, ...unread('state')]);
  app.write('snapshots', [...file.snapshots, ...unread('day')]);
}

function applyName(app: Application, c: Change): void {
  if (app.foreign(c, cloudText(app.raw.name, app.id, 'project-name'))) app.lose([c], c.path);
  else app.write('name', c.v);
}

function applySetting(app: Application, c: Change): void {
  const read = cloudSettings(app.raw.settings, app.id) as unknown as Raw;
  if (app.foreign(c, read[c.path[1]])) app.lose([c], c.path);
  else app.write('settings', { ...app.settings(), [c.path[1]]: stripUndefined(c.v) });
}

/** A row with these values. Everything else in it is left as it is. */
function withValues(kind: EntityKind, row: unknown, fields: Change[]): unknown {
  const target: Raw = { ...((kind === 'day' ? (row as Raw).counts : row) as Raw) };
  for (const c of fields) {
    if (c.v === undefined) delete target[c.path[2]];
    else target[c.path[2]] = c.v;
  }
  return kind === 'day' ? { ...(row as Raw), counts: target } : target;
}

/** The changes to one day or state, with the account's rows of it (null: another row, or one the app cannot read). */
interface Group {
  kind: EntityKind;
  id: string;
  all: Change[];
  /** The change that adds or deletes the whole of it, if there is one. */
  whole?: Change;
  fields: Change[];
  stored: unknown[];
  rows: Array<Raw | null>;
}

function groupOf(app: Application, all: Change[]): Group {
  const [kind, id] = all[0].path as [EntityKind, string];
  const list = KINDS[kind];
  const stored = app.list(list.field);
  const rows = stored.map((x, i) => {
    const row = list.read(x, app.id);
    if (!row || list.id(row) !== id) return null;
    const values = list.values(row);
    return kind === 'state' && typeof (x as Raw).order !== 'number' ? { ...values, order: i } : values;
  });
  return { kind, id, all, whole: all.find((c) => c.path.length === 2), fields: all.filter((c) => c.path.length === 3), stored, rows };
}

/**
 * Deleted here: whether the account's row has a value this page never had. A
 * state's `order` alone is not one: deleting or moving another state rewrites it.
 */
function hasUnseen({ kind, fields }: Group, row: Raw): boolean {
  const keys = new Set([...Object.keys(row), ...fields.map((c) => c.path[2])]);
  return [...keys].some((k) => {
    if (kind === 'state' && k === 'order') return false;
    const c = fields.find((x) => x.path[2] === k);
    return c ? !isOwn(c, row[k]) : row[k] !== undefined;
  });
}

function applyDeletion(app: Application, group: Group): void {
  if (!group.rows.some(Boolean)) return;
  if (group.rows.some((row) => row && hasUnseen(group, row))) {
    app.lose(group.all, [group.kind, group.id], ' (deleted here)');
    return;
  }
  app.write(KINDS[group.kind].field, group.stored.filter((_, i) => !group.rows[i]));
}

/** Changed or added here, and not on the account. */
function applyAddition(app: Application, group: Group): void {
  const { kind, id, whole, fields } = group;
  const list = KINDS[kind];
  const added = whole && !whole.was;
  // Theirs to delete only if the person saw it there and no attempt of theirs may have deleted it.
  if (app.late && !(added || whole?.sent.includes(false))) {
    app.lose(group.all, [kind, id]);
    return;
  }
  const from = added ? [...app.shown].reverse() : app.shown;
  const row = from.flatMap((p) => (p?.[list.field] ?? []) as Row[]).find((x) => list.id(x) === id);
  if (!row) return;
  // `row` has the copied counts already, or those the account had when it was last on the screen: then ours are not written.
  app.write(list.field, [...group.stored, stripUndefined(withValues(kind, row, fields.filter((c) => !c.filled)))]);
}

/** Whether a change goes on the account's row; when it does not, it is recorded why. */
function taken(app: Application, c: Change, row: Raw): boolean {
  const value = row[c.path[2]];
  if (c.filled) {
    if (value === undefined || isOwn(c, value)) return true;
    app.notTaken.add(keyOf(c.path)); // theirs stays; nobody gave ours, so nobody is told
    return false;
  }
  if (!app.foreign(c, value)) return true;
  app.lose([c], c.path);
  return false;
}

function applyFields(app: Application, { kind, fields, stored, rows }: Group): void {
  const row = rows.find(Boolean) as Raw;
  const take = fields.filter((c) => taken(app, c, row));
  app.write(KINDS[kind].field, stored.map((x, i) => (rows[i] ? withValues(kind, x, take) : x)));
}

/**
 * The document with the changes on it.
 *
 * On time, the later save wins, and nobody is told. `late`: a value the account
 * holds that this page neither saw nor sent stays, and the change is lost by name.
 *
 * Days and states:
 *   changed here, deleted there: brought back as `shown` (this page's screen) has
 *   it, with the changes; late, it stays deleted, by name;
 *   deleted here, changed there: it stays, with their change, and nobody is told;
 *   late, by name;
 *   added on both sides: value by value.
 */
export function applyChanges(id: string, account: Raw, changes: Changes, { late = false, shown = [] }: ApplyOptions = {}): Applied {
  const app = new Application(id, account, late, shown);
  const file = changes.get(FILE_KEY);
  if (file) applyFile(app, file.v as Content);

  const groups = new Map<string, Change[]>();
  for (const c of changes.values()) {
    const entity = entityOf(c.path);
    if (entity) groups.set(entity, [...(groups.get(entity) ?? []), c]);
    else if (c.path[0] === 'name') applyName(app, c);
    else if (c.path[0] === 'settings') applySetting(app, c);
  }
  for (const all of groups.values()) {
    const group = groupOf(app, all);
    if (group.whole && !group.whole.v) applyDeletion(app, group);
    else if (group.rows.some(Boolean)) applyFields(app, group);
    else applyAddition(app, group);
  }
  return app;
}

// ── What became of an attempt ───────────────────────────

/** What an attempt hands over. A value given since is another object. */
export type Carried = ReadonlyMap<string, Change>;

/** What the attempt carried leaves the queue. A value given since stays, the same value typed again included. */
function dropCarried(changes: Changes, carried: Carried): void {
  for (const [k, c] of carried) if (changes.get(k) === c) changes.delete(k);
}

/** The attempt has handed `now` over: what it wrote for each change. */
export function handedOver(carried: Carried, { notTaken }: Applied, now: Content): void {
  for (const [k, c] of carried) {
    if (notTaken.has(k)) continue;
    if (c.filled) c.v = valueAt(now, c.path); // a day brought back has the count of the screen: that is what stands
    c.sent.push(c.v);
  }
}

/** The attempt is certainly not on the account. */
export function notLanded(carried: Carried, { notTaken }: Applied): void {
  for (const [k, c] of carried) if (!notTaken.has(k)) c.sent.pop();
}

/**
 * The attempt committed: what it carried is on the account, or was judged, and
 * goes. What was given meanwhile stays; where the account (`now`, as just written)
 * has a value this page sent, it is now a change of that one. A later change to a
 * value just named goes with it: the person is told once.
 */
export function committed(changes: Changes, carried: Carried, lost: Applied['lost'], now: Content): void {
  dropCarried(changes, carried);
  for (const c of changes.values()) {
    const value = valueAt(now, c.path);
    if (c.sent.some((v) => same(v, value))) c.was = value;
    c.sent = []; // no earlier attempt can land after this one
  }
  dropChangedBack(changes);
  for (const { path } of lost) forget(changes, keyOf(path));
}

/**
 * The attempt was given up: what it carried goes. What was given since stays,
 * still a change of what the person first saw. Where they first saw it in the
 * given-up work (a day it added, a file), it is a change of what the account has.
 */
export function givenUp(id: string, changes: Changes, carried: Carried, account: Raw = {}): void {
  dropCarried(changes, carried);
  const now = cloudProjectData(id, account);
  const file = changes.has(FILE_KEY) ? undefined : (carried.get(FILE_KEY)?.v as Content | undefined);
  if (file) for (const c of changes.values()) c.was = valueAt(now, c.path);
  dropChangedBack(changes);
  for (const c of [...changes.values()]) {
    const entity = entityOf(c.path);
    const path = c.path.slice(0, 2);
    if (!entity || changes.has(entity) || valueAt(now, path)) continue;
    const old = carried.get(entity);
    // Only the given-up work had this day or state: the change brings it.
    if (old?.v === true || (file && valueAt(file, path))) changes.set(entity, { path, was: false, v: true, sent: old?.sent ?? [] });
  }
}

/** Of the changes just named, those still true now that the account holds `written`: not one taken back meanwhile. */
export function stillLost(id: string, written: Raw, changes: Changes, lost: Applied['lost']): Applied['lost'] {
  const now = new Set(applyChanges(id, written, changes, { late: true }).lost.map((l) => l.label));
  return lost.filter((l) => now.has(l.label));
}
