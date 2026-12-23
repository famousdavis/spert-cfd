// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * People with the CFD tab open, on the real driver, the real SDK and the
 * emulator. A Tab shows what the driver gives it, and each edit is made on what
 * it shows. Shorthand for a project's days: `01=5 02=1` (backlog counts).
 */
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest'
import { initializeApp } from 'firebase/app'
import { connectFirestoreEmulator, initializeFirestore, memoryLocalCache, terminate, type Firestore } from 'firebase/firestore'
import { createFirestoreDriver } from '@/lib/firestore-driver'
import type { StorageDriver } from '@/lib/storage-driver'
import { listHolds } from '@/lib/account/holds'
import type { Project, Snapshot } from '@/types'
import { client, closeClients, newProject, seedMembers, serverProject, sleep, uniqueId, waitFor } from '../helpers'
import { clearFaults } from './faults'
import { CutLink, SlowLink } from './links'

export type CloudDriver = Required<StorageDriver>
export const wire = new CutLink()
export const slow = new SlowLink()

const opened: Firestore[] = []
let seq = 0
/** One device of `uid`, through a link. */
export function via(link: CutLink | SlowLink, uid: string): Firestore {
  const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT, apiKey: 'demo-key' }, `link-${seq++}`)
  const db = initializeFirestore(app, { localCache: memoryLocalCache() })
  connectFirestoreEmulator(db, '127.0.0.1', link.port, { mockUserToken: { user_id: uid } })
  opened.push(db)
  return db
}
export const driverOn = (uid: string, db: Firestore) => createFirestoreDriver(uid, db) as CloudDriver

const drivers: CloudDriver[] = []
/** The links and their upkeep, for a test file: call once, at the top. */
export function withLinks() {
  beforeAll(() => Promise.all([wire.open(), slow.open()]))
  afterAll(() => Promise.all([wire.close(), slow.close()]))
  beforeEach(reset)
  afterEach(async () => {
    reset()
    for (const d of drivers.splice(0)) {
      d.dispose()
      d.cancelPendingSaves()
    }
    await Promise.all(opened.splice(0).map((db) => terminate(db)))
    await closeClients()
  })
}
function reset() {
  wire.up()
  slow.delay = 0
  clearFaults()
  localStorage.clear()
}

export const day = (d: string, count = 1): Snapshot => ({ date: `2026-12-${d}`, counts: { backlog: count } })
/** The days of a project, or of a stored document, in short. */
export function cells(p: { snapshots?: unknown } | null | undefined): string {
  const rows = (p?.snapshots ?? []) as Array<{ date: string; counts: Record<string, number> }>
  return rows.map((s) => `${s.date.slice(-2)}=${s.counts.backlog ?? 0}`).sort().join(' ')
}
export const onServer = async (id: string) => cells(await serverProject(id))
export const nameOnServer = async (id: string) => (await serverProject(id))?.name

export interface Answer { v: string }
export function watch(p: Promise<unknown>): Answer {
  const answer = { v: 'pending' }
  p.then(() => { answer.v = 'resolved' }, (e: { code?: string }) => { answer.v = `rejected:${e.code ?? e}` })
  return answer
}

/** One open CFD tab. */
export class Tab {
  shown!: Project
  readonly screens: string[] = []
  readonly named: string[] = []
  private unlisten = () => {}
  constructor(readonly d: CloudDriver, readonly id: string) {
    drivers.push(d)
    d.onSaveLost((e) => this.named.push(`${e.code}:${e.what.join('+')}`))
  }
  static async open(d: CloudDriver, id: string): Promise<Tab> {
    const tab = new Tab(d, id)
    tab.listen()
    tab.take((await d.loadProject(id))!)
    return tab
  }
  listen() { this.unlisten = this.d.onProjectChange(this.id, (p) => { if (p) this.take(p) }) }
  close() { this.unlisten() }
  private take(p: Project) {
    this.shown = p
    this.screens.push(cells(p))
  }
  get cells() { return cells(this.shown) }

  edits(make: (p: Project) => Partial<Project>): Answer {
    const from = this.shown
    return watch(this.d.saveProject({ ...from, ...make(from) }, from))
  }
  sets(d: string, count: number): Answer {
    return this.edits((p) => ({
      snapshots: p.snapshots.map((s) => (s.date.endsWith(`-${d}`) ? { ...s, counts: { ...s.counts, backlog: count } } : s)),
    }))
  }
  adds(d: string, count: number): Answer { return this.edits((p) => ({ snapshots: [...p.snapshots, day(d, count)] })) }
  deletes(d: string): Answer { return this.edits((p) => ({ snapshots: p.snapshots.filter((s) => !s.date.endsWith(`-${d}`)) })) }
  renames(name: string): Answer { return watch(this.d.renameProject(this.id, name, this.shown.name)) }

  /** Until nothing of it is unsent, and the listener has had time to bring what there is. */
  async settled(ms = 60_000): Promise<boolean> {
    const done = await waitFor(() => !this.d.isUnsent(this.id), ms)
    await sleep(500)
    return done
  }
  /** The tab closes: `pagehide`, and then nothing more is sent. */
  async shuts(db: Firestore): Promise<number> {
    const held = this.d.closeHold()
    this.d.cancelPendingSaves()
    await disconnected(db)
    return held
  }
}
export async function disconnected(db: Firestore) {
  opened.splice(opened.indexOf(db), 1)
  await terminate(db)
}

/** One person through `link`, with a project of these days open. */
export async function alone(link: CutLink | SlowLink, days: Snapshot[], name = 'Before') {
  const uid = uniqueId('u')
  const db = via(link, uid)
  const d = driverOn(uid, db)
  const p = { ...newProject(uniqueId('p'), name), snapshots: days }
  await d.createProject(p)
  const tab = await Tab.open(d, p.id)
  await sleep(300)
  return { uid, db, d, p, tab }
}

/** Ana, the owner, connected straight (or through `anaBy`), and Ben, an editor, through `link`; both have it open. */
export async function two(link: CutLink | SlowLink, days: Snapshot[], anaBy?: SlowLink) {
  const [anaUid, benUid] = [uniqueId('ana'), uniqueId('ben')]
  const ana = driverOn(anaUid, anaBy ? via(anaBy, anaUid) : client(anaUid))
  const p = { ...newProject(uniqueId('p'), 'Shared'), snapshots: days }
  await ana.createProject(p)
  await seedMembers(p.id, { [benUid]: 'editor' })
  const anaTab = await Tab.open(ana, p.id)
  const benDb = via(link, benUid)
  const benTab = await Tab.open(driverOn(benUid, benDb), p.id)
  await sleep(500)
  return { p, ana: anaTab, ben: benTab, anaUid, benUid, benDb }
}

/** What this browser holds for `uid`, each in short. */
export const held = (uid: string) =>
  listHolds(uid).map(({ hold }) => ({ name: hold.name, days: cells(hold.project), shared: hold.shared, mayHaveLanded: hold.mayHaveLanded }))
export const holdKeys = (uid: string) =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith(`spertcfd-acct:unsent:${uid}:`))
