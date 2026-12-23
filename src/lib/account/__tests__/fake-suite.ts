// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * A fake Firebase for the account layer: many documents, several people, and
 * page loads that share one server and one browser. The REAL driver, session
 * and move run over it.
 *
 * What it does as the installed SDK does (firebase 12.12.1; see FAKES.md in the
 * ACCT26 evidence for what each was checked against):
 *  - `signOut` and the sign-in window report to the auth listener BEFORE they resolve;
 *  - a read of a project that is not there is refused, as one of a stranger's is;
 *  - offline, a server read fails `unavailable`; a write waits, and its promise with it;
 *  - `terminate()`: a read in flight rejects `aborted`; a later call throws
 *    `failed-precondition`; a write never answered stays unanswered; and while
 *    a transaction's commit is out, `terminate()` itself does not settle;
 *  - writes of one page land in order;
 *  - a listener is told the server's state once, when it is online, and again when that state changes (`tell()`);
 *    refused, it is told so and hears no more; ended with its instance. It says nothing from the cache, which is what
 *    the driver leaves out;
 *  - a Connect AI session (v0.28.0) holds the server's own times, and `refuses` can say what the rules would of a write.
 *
 * Its state outlives `vi.resetModules()`, which is how a test loads the page again.
 */
import { vi } from 'vitest';
import type { User } from 'firebase/auth';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a stored document: any shape, read freely by the tests
export type Raw = Record<string, any>;
export const clone = <T,>(x: T): T => (x === undefined ? x : structuredClone(x));
export const coded = (code: string) => Object.assign(new Error(code), { code });

interface Instance { app: object; dead: boolean; gone: boolean; out: Set<object>; reads: Set<(err: unknown) => void> }
interface Ref { db: Instance; path: string }
/** What a write asks for, for `refuses`. */
export interface Asked { how: 'set' | 'update' | 'delete'; path: string; data: Raw }
interface Write { db: Instance; path: string; asked?: Asked; land(): void; resolve(): void; reject(err: unknown): void }
type Step<T> = (lock: { name: string } | null) => T | Promise<T>;
type AuthListener = (user: User | null) => void;
/** `now` is what the server would tell it, or throws the refusal; `heard` is what it was told last. */
interface Listener { db: Instance; what: string; now(): unknown; heard?: string; next(snap: unknown): void; refused?(err: unknown): void }

function newInstance(app: object = {}): Instance {
  return { app, dead: false, gone: false, out: new Set(), reads: new Set() };
}

class World {
  docs = new Map<string, Raw>();
  /** Every write that landed, and every instance ended, in order. */
  log: string[] = [];
  online = true;
  /** A write (`set users/u1`) or a read (`get users/u1`) this returns a code for fails with it; a listener (`listen list`) hears nothing. */
  fails: (what: string) => string | undefined = () => undefined;
  /** The rules' answer to a write as it lands: a code refuses it. */
  refuses: (asked: Asked) => string | undefined = () => undefined;
  /** A write or read this returns true for waits for `release()`, and so does what a listener of it would hear. */
  holds: (what: string) => boolean = () => false;
  waiting: Array<{ what: string; go(): void }> = [];
  writes: Write[] = [];
  /** Runs as each write lands. True: the page is gone at that moment, so its answer and everything after it never happen. */
  landed: (path: string) => boolean | void = () => {};
  /** Projects the account's list still shows with a write of this page's own in them. */
  unconfirmed = new Set<string>();
  currentUser: User | null = null;
  authListeners = new Set<AuthListener>();
  listeners = new Set<Listener>();
  /** Auth knows who is signed in. */
  authReady: Promise<void> = Promise.resolve();
  /** The instance `lib/firebase.ts` makes at a page load. */
  db = newInstance();
  /** What the sign-in window does. */
  popup: () => User | string = () => 'auth/popup-closed-by-user';
  windowOpened: () => void = () => {};

  get uid(): string { return this.currentUser?.uid ?? ''; }

  release(): void {
    this.holds = () => false;
    for (const { go } of this.waiting.splice(0)) go();
    this.tell();
  }
  /** Back online: the waiting writes land, in order, and the listeners hear what they missed. */
  connect(): void {
    this.online = true;
    this.pump();
    this.tell();
  }
  /** The listeners hear what changed. A test calls it after changing `docs` itself, as another person would. */
  tell(): void {
    if (!this.online) return;
    for (const l of [...this.listeners]) {
      if (l.db.dead || l.db.gone) { this.listeners.delete(l); continue; }
      if (this.holds(l.what) || this.fails(`listen ${l.what}`)) continue;
      let snap: unknown;
      try {
        snap = l.now();
      } catch (err) {
        this.listeners.delete(l);
        l.refused?.(err);
        continue;
      }
      const heard = JSON.stringify(snap, (_k, v) => (typeof v === 'function' ? undefined : v));
      if (heard === l.heard) continue;
      l.heard = heard;
      l.next(snap);
    }
  }
  pump(): void {
    while (this.online && this.writes.length) {
      const next = this.writes[0];
      const what = `set ${next.path}`;
      if (this.holds(what)) {
        if (!this.waiting.some((x) => x.what === what)) this.waiting.push({ what, go: () => this.pump() });
        return;
      }
      this.writes.shift();
      const code = this.fails(what) ?? (next.asked && this.refuses(next.asked));
      if (code) next.reject(coded(code));
      else {
        next.land();
        this.log.push(what);
        if (this.landed(next.path)) next.db.gone = true;
        else next.resolve();
        this.tell();
      }
    }
  }
  /** Another tab, or the server, changes who is signed in. */
  report(user: User | null): void {
    this.currentUser = user;
    for (const listener of [...this.authListeners]) listener(user);
  }
  /** The page went: its listeners, its instances and their unsent writes with it. */
  closePage(): void {
    this.db.gone = true;
    this.authListeners.clear();
    this.listeners.clear();
    this.writes = [];
    this.waiting = [];
    this.locks.clear();
    this.db = newInstance();
  }
  newTab(): void { this.db = newInstance(); }
  /** Web Locks, exclusive: one queue for each name, across the tabs; `ifAvailable` answers null for one that is taken; `signal` gives the wait up. */
  locks = new Map<string, Promise<unknown>>();
  request = <T,>(name: string, a: Step<T> | { ifAvailable?: boolean; signal?: AbortSignal }, b?: Step<T>): Promise<T> => {
    const [how, step] = typeof a === 'function' ? [{} as { ifAvailable?: boolean; signal?: AbortSignal }, a] : [a, b!];
    if (how.ifAvailable && this.locks.has(name)) return Promise.resolve(step(null));
    const mine = (this.locks.get(name) ?? Promise.resolve()).catch(() => {}).then(() => {
      if (how.signal?.aborted) throw coded('AbortError'); // given up while it waited
      return step({ name });
    });
    this.locks.set(name, mine);
    const over = () => { if (this.locks.get(name) === mine) this.locks.delete(name); };
    mine.then(over, over);
    return mine;
  };
  projects(): Array<Raw & { id: string }> {
    return [...this.docs].filter(([p]) => p.startsWith('spertcfd_projects/')).map(([p, d]) => ({ id: p.split('/')[1], ...d }));
  }
}

const store = globalThis as typeof globalThis & { __cfdWorld?: World; __cfdSdk?: { firestore: typeof theFirestore; auth: typeof theAuth } };
export const world = (): World => (store.__cfdWorld ??= new World());
export function newWorld(): World {
  store.__cfdWorld = new World();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: store.__cfdWorld.request } });
  localStorage.clear();
  sessionStorage.clear();
  return store.__cfdWorld;
}

export const person = (uid: string): User => ({
  uid, email: `${uid}@example.test`, displayName: uid, photoURL: null, providerData: [{ providerId: 'google.com' }],
}) as unknown as User;

/** Every promise and zero-delay timer now due has run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 40; i++) await (vi.isFakeTimers() ? vi.advanceTimersByTimeAsync(0) : new Promise((r) => { setTimeout(r, 0); }));
}

// ── The SDK ────────────────────────────────────────────

const alive = (db: Instance) => { if (db.dead) throw coded('failed-precondition'); };

const DELETE = { sentinel: 'delete' };
const isUnion = (x: unknown): x is { union: unknown[] } => typeof x === 'object' && x !== null && 'union' in x;
class FieldPath {
  readonly parts: string[];
  constructor(...parts: string[]) { this.parts = parts; }
}

function put(target: Raw, [first, ...rest]: string[], value: unknown): void {
  if (rest.length) return put((target[first] ??= {}), rest, value);
  if (value === DELETE) delete target[first];
  else if (isUnion(value)) target[first] = [...new Set([...(target[first] ?? []), ...value.union])];
  else target[first] = clone(value);
}
const at = (data: Raw, parts: string[]): unknown => parts.reduce<Raw | undefined>((d, k) => d?.[k], data);

const AI_SESSIONS = 'anonymous_sessions/';
const asTime = (ms: number, nanoseconds = (ms % 1000) * 1e6) => ({ seconds: Math.floor(ms / 1000), nanoseconds });
/** Each stamp is another time, as on the server. */
let stamps = 0;
/** The document as the server keeps it: its own time for `serverTimestamp()`, and a time for a Date. */
const stored = (path: string, data: Raw): Raw => (!path.startsWith(AI_SESSIONS) ? data : Object.fromEntries(Object.entries(data).map(([k, v]) =>
  [k, v === 'server time' ? asTime(Date.now(), ++stamps) : v instanceof Date ? asTime(v.getTime()) : v])));
const withDates = (data: Raw | undefined): Raw | undefined => data && Object.fromEntries(Object.entries(data).map(([k, v]) =>
  [k, typeof v?.nanoseconds === 'number' ? { ...v, toDate: () => new Date(v.seconds * 1000 + v.nanoseconds / 1e6) } : v]));

function snapOf(path: string) {
  const data = world().docs.get(path);
  const id = path.split('/').at(-1)!;
  return {
    id, exists: () => data !== undefined, data: () => (path.startsWith(AI_SESSIONS) ? withDates(clone(data)) : clone(data)),
    metadata: { hasPendingWrites: world().unconfirmed.has(id), fromCache: false },
  };
}

function serverRead<T>(db: Instance, what: string, answer: () => T): Promise<T> {
  alive(db);
  return new Promise<T>((resolve, reject) => {
    if (db.gone) return;
    db.reads.add(reject);
    const go = () => {
      if (!db.reads.delete(reject)) return;
      const w = world();
      const code = w.online ? w.fails(what) : 'unavailable';
      if (code) return reject(coded(code));
      try { resolve(answer()); } catch (err) { reject(err); }
    };
    if (world().holds(what)) world().waiting.push({ what, go });
    else queueMicrotask(go);
  });
}

function readDoc({ db, path }: Ref) {
  return serverRead(db, `get ${path}`, () => allowed(path));
}
function allowed(path: string) {
  if (path.startsWith('spertcfd_projects/') && !world().docs.get(path)?.members?.[world().uid]) throw coded('permission-denied');
  return snapOf(path);
}

const readList = ({ db }: { db: Instance }) => serverRead(db, 'list', listNow);
function listNow() {
  const docs = world().projects().filter((p) => p.members?.[world().uid]).map((p) => snapOf(`spertcfd_projects/${p.id}`));
  return { docs, forEach: (f: (d: (typeof docs)[number]) => void) => docs.forEach(f), metadata: { hasPendingWrites: false, fromCache: false } };
}

/** `onSnapshot(ref or query, [options], next, [error])`. */
function onSnapshot({ db, path }: Ref, ...rest: unknown[]): () => void {
  alive(db);
  const [next, refused] = (typeof rest[0] === 'function' ? rest : rest.slice(1)) as [Listener['next'], Listener['refused']];
  // A query keeps its collection's path, which has no id in it.
  const now = path.includes('/') ? () => { const snap = allowed(path); return { ...snap, stored: snap.data() }; }
    : () => { const list = listNow(); return { ...list, stored: list.docs.map((d) => [d.id, d.data(), d.metadata]) }; };
  const listener: Listener = { db, what: path.includes('/') ? `get ${path}` : 'list', now, next, refused };
  world().listeners.add(listener);
  queueMicrotask(() => world().tell());
  return () => { world().listeners.delete(listener); };
}

function write({ db, path }: Ref, land: () => void, commit = false, asked?: Asked): Promise<void> {
  alive(db);
  return new Promise<void>((resolve, reject) => {
    if (db.gone) return;
    const mark = {};
    if (commit) db.out.add(mark);
    const answered = (then: () => void) => () => { db.out.delete(mark); then(); };
    world().writes.push({ db, path, asked, land, resolve: answered(resolve), reject: (err) => answered(() => reject(err))() });
    queueMicrotask(() => world().pump());
  });
}

const setDoc = vi.fn((ref: Ref, data: Raw, how: { merge?: boolean; mergeFields?: Array<string | FieldPath> } = {}) => write(ref, () => {
  const target: Raw = how.merge || how.mergeFields ? clone(world().docs.get(ref.path)) ?? {} : {};
  if (how.mergeFields) for (const f of how.mergeFields) {
    const parts = typeof f === 'string' ? [f] : f.parts;
    put(target, parts, at(data, parts));
  }
  else for (const [k, v] of Object.entries(stored(ref.path, data))) put(target, [k], v);
  world().docs.set(ref.path, target);
}, false, { how: 'set', path: ref.path, data }));

/** Of top-level fields. The rules refuse one of a document that is not there. */
const updateDoc = vi.fn((ref: Ref, data: Raw) => write(ref, () => {
  world().docs.set(ref.path, { ...world().docs.get(ref.path), ...clone(stored(ref.path, data)) });
}, false, { how: 'update', path: ref.path, data }));

async function runTransaction(db: Instance, fn: (tx: unknown) => Promise<unknown>): Promise<unknown> {
  alive(db);
  const out: Array<() => Promise<void>> = [];
  const change = (ref: Ref, data: Raw) => out.push(() => write(ref, () => {
    const target = clone(world().docs.get(ref.path)) ?? {};
    for (const [k, v] of Object.entries(data)) put(target, k.split('.'), v);
    world().docs.set(ref.path, target);
  }, true));
  if (!world().online) throw coded('unavailable');
  const result = await fn({ get: readDoc, update: change, set: (ref: Ref, data: Raw, how?: unknown) => { if (how) change(ref, data); else out.push(() => setDoc(ref, data)); } });
  for (const go of out) await go();
  return result;
}

const theFirestore = {
  FieldPath,
  initializeFirestore: (app: object) => newInstance(app),
  memoryLocalCache: () => ({}),
  terminate: vi.fn((db: Instance) => {
    db.dead = true;
    world().log.push('terminate');
    for (const reject of db.reads) reject(coded('aborted'));
    db.reads.clear();
    world().writes = world().writes.filter((w) => w.db !== db);
    return db.out.size ? new Promise<void>(() => {}) : Promise.resolve();
  }),
  doc: (db: Instance, ...parts: string[]): Ref => ({ db, path: parts.join('/') }),
  collection: (db: Instance, path: string) => ({ db, path }),
  query: (of: { db: Instance }) => of,
  where: () => ({}),
  getDoc: readDoc,
  getDocFromServer: readDoc,
  getDocs: () => { throw new Error('a list is read from the server only'); },
  getDocsFromServer: readList,
  setDoc,
  updateDoc,
  deleteDoc: (ref: Ref) => write(ref, () => { world().docs.delete(ref.path); }, false, { how: 'delete', path: ref.path, data: {} }),
  deleteField: () => DELETE,
  arrayUnion: (...union: unknown[]) => ({ union }),
  arrayRemove: () => { throw new Error('not in this fake'); },
  serverTimestamp: () => 'server time',
  onSnapshot,
  runTransaction,
};

const theAuth = {
  onAuthStateChanged: (_auth: unknown, listener: AuthListener) => {
    world().authListeners.add(listener);
    void world().authReady.then(() => { if (world().authListeners.has(listener)) listener(world().currentUser); });
    return () => { world().authListeners.delete(listener); };
  },
  signInWithPopup: vi.fn(async () => {
    world().windowOpened();
    const who = world().popup();
    if (typeof who === 'string') throw coded(who);
    world().report(who);
    await Promise.resolve();
    return { user: who };
  }),
  signOut: vi.fn(async () => {
    world().log.push('signOut');
    world().report(null);
    await settleMicrotasks();
    world().log.push('signOut resolved');
  }),
};
const settleMicrotasks = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

// One SDK for the whole file, as one world: a test's spies are the ones the page calls.
const sdk = (store.__cfdSdk ??= { firestore: theFirestore, auth: theAuth });
export const firestore = sdk.firestore;
export const authModule = sdk.auth;

/** `@/lib/firebase`. */
export const firebaseLib = (functions: object | null = null) => ({
  isFirebaseConfigured: true,
  auth: { get currentUser() { return world().currentUser; }, authStateReady: () => world().authReady },
  /** A module mock outlives `vi.resetModules()`: read at each load. */
  get db() { return world().db; },
  googleProvider: { id: 'google' },
  microsoftProvider: { id: 'microsoft' },
  functions,
});
