// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The relay, for the tests (v0.28.0): over `fake-suite`, what the deployed rules let a browser write into a session,
 * and the two calls. Every copy that arrives is held to what the relay's reader accepts. A test file mocks:
 *
 *   vi.mock('firebase/firestore', async () => (await import('@/lib/account/__tests__/fake-suite')).firestore)
 *   vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule)
 *   vi.mock('@/lib/firebase', async () => (await import('@/lib/account/__tests__/fake-suite')).firebaseLib({}))
 *   vi.mock('firebase/functions', async () => (await import('./relay')).functionsModule)
 */
import { vi } from 'vitest';
import { clone, coded, newWorld, world, type Asked, type Raw } from '@/lib/account/__tests__/fake-suite';
import type { AiCopy } from '../copy';
import { readerFaults } from './reader-checks';

const CREATE = ['createdAt', 'lastActiveAt', 'browserConnectedAt', 'expiresAt', 'openProductId', 'consentWrite', 'consentRead', 'lastSeq', 'appVersion', 'appId'];
/** What the rules would let a browser update. The app itself is held to `HEARTBEAT` (session.test.ts). */
const UPDATE = ['browserConnectedAt', 'lastActiveAt', 'expiresAt', 'openProductId', 'consentRead'];
const COPY = ['product', 'project', 'updatedAt', 'expiresAt'];
const only = (data: Raw, names: string[]) => Object.keys(data).every((k) => names.includes(k));

class Relay {
  /** Each write to a session or its copy that landed, or was refused. */
  asked: Array<Asked & { refused?: string }> = [];
  /** The copies that landed. */
  copies: AiCopy[] = [];
  faults: string[] = [];
  calls: Array<{ name: string; sessionId: string }> = [];
  /** The next answers of the two calls: `silent` never answers. */
  answers: 'yes' | 'no' | 'silent' = 'yes';
  codes = 0;

  /** The rules. A write they pass is about to land. */
  refuses = (asked: Asked): string | undefined => {
    if (!asked.path.startsWith('anonymous_sessions/')) return undefined;
    const refused = this.allowed(asked) ? undefined : 'permission-denied';
    this.asked.push({ ...asked, data: clone(asked.data), refused });
    if (!refused && asked.how === 'set' && asked.path.includes('/snapshot/')) {
      this.copies.push(clone(asked.data.project) as AiCopy);
      this.faults.push(...readerFaults(asked.data.project));
    }
    return refused;
  };
  private allowed({ how, path, data }: Asked): boolean {
    const [, id, copy] = path.split('/');
    const session = world().docs.get(`anonymous_sessions/${id}`);
    if (copy) return how === 'delete' || (session?.consentRead === true && only(data, COPY));
    if (how === 'set') return !session && only(data, CREATE) && CREATE.every((k) => k in data);
    return how === 'update' && !!session && only(data, UPDATE);
  }

  call = async (name: string, input: { sessionId: string }): Promise<{ data: unknown }> => {
    if (name === 'claimPendingInvitations') return { data: { claimed: [] } };
    this.calls.push({ name, sessionId: input.sessionId });
    if (this.answers === 'silent') return new Promise(() => {});
    if (this.answers === 'no' || !world().online) throw coded('functions/internal');
    if (name === 'generatePairingCode') return { data: { code: `amber-river-${1000 + ++this.codes}` } };
    if (name !== 'teardownAiSession') throw coded('functions/not-found');
    for (const path of [...world().docs.keys()]) if (path.split('/')[1] === input.sessionId) world().docs.delete(path);
    world().log.push(`teardown ${input.sessionId}`);
    world().tell();
    return { data: { status: 'ok' } };
  };

  sessions = (): string[] => [...world().docs.keys()].filter((p) => /^anonymous_sessions\/[^/]+$/.test(p)).map((p) => p.split('/')[1]);
  session = (id: string): Raw | undefined => world().docs.get(`anonymous_sessions/${id}`);
  copyOf = (id: string): AiCopy | undefined => world().docs.get(`anonymous_sessions/${id}/snapshot/current`)?.project;
  /** The one session there is. */
  get id(): string {
    const ids = this.sessions();
    if (ids.length !== 1) throw new Error(`${ids.length} sessions`);
    return ids[0];
  }
  get copy(): AiCopy | undefined { return this.copyOf(this.id); }
  teardowns = (): string[] => this.calls.filter((c) => c.name === 'teardownAiSession').map((c) => c.sessionId);
  /** An assistant uses the code, or calls a tool. */
  assistant(id: string, fields: Raw = {}): void {
    const seconds = Math.floor(Date.now() / 1000);
    world().docs.set(`anonymous_sessions/${id}`, { ...this.session(id), aiLastSeenAt: { seconds, nanoseconds: 0 }, ...fields });
    world().tell();
  }
}

const kept = globalThis as typeof globalThis & { __cfdRelay?: Relay };
export const relay = (): Relay => kept.__cfdRelay!;

export const functionsModule = {
  httpsCallable: (_functions: unknown, name: string) => (input: { sessionId: string }) => relay().call(name, input),
};

/** A new world with a relay in it. Storage tells every tab of each change, as a browser tells the others. */
export function newRelay(): Relay {
  const w = newWorld();
  kept.__cfdRelay = new Relay();
  w.refuses = kept.__cfdRelay.refuses;
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => !cable.pulled });
  cable.pulled = false;
  vi.restoreAllMocks();
  for (const name of ['setItem', 'removeItem'] as const) {
    const real = Storage.prototype[name];
    vi.spyOn(Storage.prototype, name).mockImplementation(function (this: Storage, key: string, value?: string) {
      const before = this.getItem(key);
      real.call(this, key, value as string);
      const now = this.getItem(key);
      if (this === localStorage && now !== before) queueMicrotask(() => window.dispatchEvent(new StorageEvent('storage', { key, newValue: now })));
    });
  }
  return kept.__cfdRelay;
}

const cable = { pulled: false };
/** The browser knows that it is offline. `world().online = false` alone is a server that does not answer. */
export function goOffline(): void {
  cable.pulled = true;
  world().online = false;
}
export function goOnline(): void {
  cable.pulled = false;
  world().connect();
  window.dispatchEvent(new Event('online'));
}
