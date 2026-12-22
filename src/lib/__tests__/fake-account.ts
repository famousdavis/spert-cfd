// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * A fake Firestore for the cloud driver's save path: one project document, one
 * page, moved stage by stage by the test. The REAL driver runs over it; nothing
 * here knows how the driver decides anything.
 *
 * It does what the installed SDK was measured to do (ACCT26, the emulator and
 * the browser build):
 *  - a transaction runs its function; its commit is refused when the document
 *    changed since its read;
 *  - an answer can be lost after the commit landed;
 *  - a read of a project that is not there is refused;
 *  - with a listener open and heard, `getDocFromServer` answers with the
 *    listener's own view, not the server's;
 *  - from a commit's hand-over to its answer the listener brings nothing new,
 *    though what was already due at the hand-over may still be heard;
 *  - an acknowledgement delivers nothing by itself.
 *
 *   vi.mock('firebase/firestore', async () => (await import('./fake-account')).firestore)
 */
import { vi } from 'vitest';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a stored document: any shape, read freely by the tests
export type Raw = Record<string, any>;

export const clone = <T,>(x: T): T => (x === undefined ? x : (JSON.parse(JSON.stringify(x)) as T));

export const coded = (code: string) => Object.assign(new Error(code), { code });

type Snap = ReturnType<typeof snapOf>;
type OnSnap = (snap: Snap) => void;
type OnError = (err: unknown) => void;
interface Ref { col: string; id?: string }

interface FakeTransaction {
  get(): Promise<Snap>;
  set(ref: unknown, data: Raw, options?: { mergeFields?: string[] }): void;
  update(ref: unknown, data: Raw): void;
}

export interface Tx {
  fn: (tx: FakeTransaction) => Promise<unknown>;
  stage: 'read' | 'commit' | 'answer';
  /** The version it read. */
  ver: number;
  read?: Raw;
  /** The document as its writes leave it (as it read it, when it writes nothing). */
  write?: Raw;
  wrote: boolean;
  result?: unknown;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
}

/** What happens to a transaction at its next stage. `odd-code`: a failure of no known kind (`internal`). */
export type Outcome = 'ok' | 'offline' | 'lost-landed' | 'lost' | 'refused' | 'odd-code';

const PROJECT = 'p';
const DELETED = '__deleted__';

function setAt(target: Raw, path: string[], value: unknown): void {
  const [first, ...others] = path;
  if (others.length) setAt((target[first] ??= {}), others, value);
  else if (value === DELETED) delete target[first];
  else target[first] = clone(value);
}

const snapOf = (d: Raw | null) => ({
  id: PROJECT,
  exists: () => d !== null,
  data: () => clone(d) as Raw,
  metadata: { hasPendingWrites: false, fromCache: false },
});

/** The account's server, the network between, and what the page's SDK holds. */
export class Account {
  doc: Raw | null = null;
  ver = 0;
  tx: Tx | null = null;
  /** Transactions started. */
  attempts = 0;
  /** Versions on their way to the listener. */
  deliveries: Raw[] = [];
  listener: OnSnap | null = null;
  /** What the open listener last brought. */
  view: Raw | null = null;
  /** `updatedAt` -> version, and version -> document. */
  versions = new Map<unknown, number>();
  documents = new Map<number, Raw>();
  reads: Array<() => void> = [];
  creates: Array<{ data: Raw; resolve: () => void; reject: OnError }> = [];
  /** Deletes of the project not answered yet. Answering one does not touch `doc`. */
  deletes: Array<{ resolve: () => void; reject: OnError }> = [];
  /** The writes of the person's settings, each answered at once unless `holdSettings`. */
  settings: Raw[] = [];
  holdSettings: Array<() => void> | null = null;
  /** The transaction's function returned its writes. */
  handedOver: (t: Tx) => void = () => {};
  started: () => void = () => {};
  /** Deliveries already due at a commit's hand-over: they may still be heard. */
  private due = 0;
  private fell: OnError | null = null;

  /** Anyone's write, on the server. */
  set(d: Raw): void {
    this.doc = d;
    this.ver++;
    this.versions.set(d.updatedAt, this.ver);
    this.documents.set(this.ver, clone(d));
    if (this.listener) this.deliveries.push(clone(d));
  }

  /** A collaborator changes these fields. */
  change(fields: Raw, updatedAt: string): void {
    this.set({ ...clone(this.doc), ...clone(fields), updatedAt });
  }

  listen(next: OnSnap, error: OnError): () => void {
    this.listener = next;
    this.fell = error;
    this.view = null;
    if (this.doc) this.deliveries.push(clone(this.doc));
    return () => {
      if (this.listener !== next) return;
      this.listener = null;
      this.view = null;
      this.deliveries = [];
    };
  }

  private get listenerBlocked(): boolean {
    if (!this.tx || this.tx.stage === 'read') return false;
    return this.tx.stage === 'answer' || this.due === 0;
  }

  /** The listener hears the next version, or (`all`) only the newest of those due. False: nothing to hear now. */
  deliver(all: boolean): boolean {
    if (!this.listener || !this.deliveries.length || this.listenerBlocked) return false;
    const committing = this.tx?.stage === 'commit';
    const most = committing ? this.due : Infinity;
    const heard = this.deliveries.splice(0, all ? most : 1);
    if (committing) this.due -= heard.length;
    this.view = heard.at(-1)!;
    this.listener(snapOf(this.view));
    return true;
  }

  /** Access is lost: the listener ends with an error, and brings nothing more. */
  revoke(): void {
    const fell = this.fell;
    this.listener = null;
    this.fell = null;
    this.view = null;
    this.deliveries = [];
    fell?.(coded('permission-denied'));
  }

  begin(fn: Tx['fn']): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (this.tx) throw new Error('two transactions at once');
      this.tx = { fn, stage: 'read', ver: -1, wrote: false, resolve, reject };
      this.attempts++;
      this.started();
    });
  }

  private async fail(t: Tx, code: string, text: string): Promise<string> {
    this.tx = null;
    t.reject(coded(code));
    await settle();
    return text;
  }

  /** The transaction out now fails with this code: at its read, or after its writes were handed over. */
  async failWith(code: string): Promise<void> {
    if (this.tx) await this.fail(this.tx, code, '');
  }

  /** Move the transaction one stage. Says what happened. */
  async step(how: Outcome): Promise<string> {
    const t = this.tx;
    if (!t) return '';
    if (how === 'odd-code') return this.fail(t, 'internal', 'the attempt fails (internal)');
    if (t.stage === 'read') return this.stepRead(t, how);
    if (t.stage === 'commit') return this.stepCommit(t, how);
    this.tx = null;
    t.resolve(t.result);
    await settle();
    return 'the answer arrives';
  }

  private async stepRead(t: Tx, how: Outcome): Promise<string> {
    if (how === 'offline') return this.fail(t, 'unavailable', 'the attempt cannot reach the account');
    if (how === 'refused') return this.fail(t, 'permission-denied', 'the attempt is refused (permission-denied)');
    if (!this.doc) return this.fail(t, 'permission-denied', 'the attempt is refused: there is no project');
    t.read = clone(this.doc);
    t.ver = this.ver;
    try {
      t.result = await t.fn({
        get: async () => snapOf(t.read!),
        set: (_ref, data, options) => {
          const fields = options?.mergeFields ?? Object.keys(data);
          t.wrote = true;
          t.write = { ...clone(t.read), ...Object.fromEntries(fields.map((f) => [f, clone(data[f])])) };
        },
        update: (_ref, data) => {
          t.wrote = true;
          t.write = clone(t.read)!;
          for (const [path, value] of Object.entries(data)) setAt(t.write, path.split('.'), value);
        },
      });
    } catch (err) {
      this.tx = null;
      t.reject(err);
      await settle();
      return 'the function threw';
    }
    t.write ??= clone(t.read);
    t.stage = 'commit';
    this.due = this.deliveries.length;
    this.handedOver(t);
    return 'the attempt reads the account and sends its writes';
  }

  private async stepCommit(t: Tx, how: Outcome): Promise<string> {
    if (how === 'offline' || how === 'lost') {
      return this.fail(t, 'unavailable', 'the commit never lands; no answer');
    }
    if (t.ver !== this.ver) return this.fail(t, 'failed-precondition', 'contention: refused');
    if (how === 'refused' && !t.wrote) {
      return this.fail(t, 'permission-denied', 'the commit of a read alone is refused (permission-denied)');
    }
    if (how === 'refused') return this.fail(t, 'invalid-argument', 'the commit is refused for good (invalid-argument)');
    if (t.wrote) this.set(clone(t.write!)); // a read-only transaction writes nothing
    if (how === 'lost-landed') return this.fail(t, 'unavailable', 'the commit LANDS; the answer is lost');
    t.stage = 'answer';
    return 'the commit lands';
  }

  /** Every attempt there is, each to its end. A driver that never stops asking fails here. */
  async run(how: Outcome = 'ok'): Promise<void> {
    for (let i = 0; this.tx; i++) {
      if (i > 100) throw new Error('it never stops asking');
      await this.step(how);
    }
  }
}

let account = new Account();
/** A new, empty account, which the mocked SDK below talks to from now on. */
export function newAccount(): Account {
  account = new Account();
  return account;
}

/** Let everything already answered take effect. No timer moves. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 14; i++) await null;
}

const isProject = (ref: Ref) => ref.col === 'spertcfd_projects' && !!ref.id;
/** The rules refuse a read of a project that is not there. */
const answeredLater = (a: Account): Promise<Snap> =>
  new Promise<void>((resolve) => { a.reads.push(resolve); }).then(() => {
    if (!a.doc) throw coded('permission-denied');
    return snapOf(a.doc);
  });

/** `firebase/firestore`, as far as the driver's save path uses it. The person's settings document is missing. */
export const firestore = {
  doc: (_db: unknown, col: string, id: string): Ref => ({ col, id }),
  collection: (_db: unknown, col: string): Ref => ({ col }),
  query: (c: Ref) => c,
  where: () => null,
  deleteField: () => DELETED,
  FieldPath: class { readonly path: string[]; constructor(...path: string[]) { this.path = path; } },
  arrayUnion: (x: unknown) => ({ union: x }),
  arrayRemove: (x: unknown) => ({ remove: x }),
  getDoc: async () => snapOf(null),
  getDocFromServer: (ref: Ref): Promise<Snap> => {
    const a = account;
    if (!isProject(ref)) return Promise.resolve(snapOf(null));
    return a.listener && a.view ? Promise.resolve(snapOf(a.view)) : answeredLater(a);
  },
  getDocs: () => Promise.reject(new Error('getDocs may answer from the cache')),
  /** The project alone, as the server has it. */
  getDocsFromServer: async () => {
    const { doc } = account;
    return { forEach: (take: (d: Snap) => void) => { if (doc) take(snapOf(doc)); } };
  },
  deleteDoc: (): Promise<void> => {
    const a = account;
    return new Promise((resolve, reject) => { a.deletes.push({ resolve, reject }); });
  },
  setDoc: (ref: Ref, data: Raw): Promise<void> => {
    const a = account;
    if (!isProject(ref)) {
      a.settings.push(data);
      return a.holdSettings ? new Promise((resolve) => { a.holdSettings!.push(resolve); }) : Promise.resolve();
    }
    return new Promise((resolve, reject) => { a.creates.push({ data: clone(data), resolve, reject }); });
  },
  onSnapshot: (ref: Ref, next: OnSnap | object, error: OnError): (() => void) =>
    (isProject(ref) ? account.listen(next as OnSnap, error) : () => {}),
  runTransaction: (_db: unknown, fn: Tx['fn'], options?: { maxAttempts?: number }) => {
    if (options?.maxAttempts !== 1) throw new Error('the retries are the driver\'s own: maxAttempts must be 1');
    return account.begin(fn);
  },
};

/** A browser's storage, for a node test file: call once, at the top. */
export function fakeLocalStorage(): void {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => { items.set(k, String(v)); },
    removeItem: (k: string) => { items.delete(k); },
    clear: () => { items.clear(); },
    key: (i: number) => [...items.keys()][i] ?? null,
    get length() { return items.size; },
  } satisfies Storage);
}

/** The holds in this browser, by key. */
export function holdKeys(): string[] {
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)
    .filter((k) => k.startsWith('spertcfd-acct:unsent:'));
}
