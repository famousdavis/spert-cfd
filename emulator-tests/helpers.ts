// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { randomUUID } from 'node:crypto'
import { vi } from 'vitest'
import { initializeApp, deleteApp } from 'firebase/app'
import {
  initializeFirestore,
  memoryLocalCache,
  connectFirestoreEmulator,
  setLogLevel,
  terminate,
  type Firestore,
} from 'firebase/firestore'
import { PROJECTS_COL } from '@/lib/firestore-helpers'
import type { Project } from '@/types'

const HOST_PORT = process.env.FIRESTORE_EMULATOR_HOST
const PROJECT_ID = process.env.GCLOUD_PROJECT
// No emulator in the environment means this file was run without the
// launcher. Throwing here fails the run instead of letting the SDK look for a
// real backend.
if (!HOST_PORT || !PROJECT_ID) {
  throw new Error('Run the emulator tier with `npm run test:emulator`.')
}
const [HOST, PORT] = HOST_PORT.split(':')

// Denied writes are expected here and the SDK logs each one; keep the output
// terse (the ship gate captures it in a 1 MiB buffer).
setLogLevel('silent')

let seq = 0
const open: Array<() => Promise<void>> = []
const listening: Array<() => void> = []

/**
 * Registers a listener's unsubscribe for closeClients. A test that fails
 * before unsubscribing would otherwise leave the listener attached, and
 * closing its client then reports an `aborted` listener error into the NEXT
 * test's counters (measured: a red test made the one after it red too).
 */
export function track(unsubscribe: () => void) {
  listening.push(unsubscribe)
  return unsubscribe
}

/**
 * One device: its own Firestore instance and cache, signed in as `uid`
 * (the emulator trusts the mock token). Two clients with the same uid are the
 * same user on two devices.
 */
export function client(uid: string): Firestore {
  const app = initializeApp({ projectId: PROJECT_ID, apiKey: 'demo-key' }, `emu-${seq++}`)
  const db = initializeFirestore(app, { localCache: memoryLocalCache() })
  connectFirestoreEmulator(db, HOST, Number(PORT), { mockUserToken: { user_id: uid } })
  open.push(async () => {
    await terminate(db)
    await deleteApp(app)
  })
  return db
}

/** A browser where nobody is signed in: its requests carry no person (v0.28.0, Connect AI). */
export function signedOutClient(): Firestore {
  const app = initializeApp({ projectId: PROJECT_ID, apiKey: 'demo-key' }, `emu-${seq++}`)
  const db = initializeFirestore(app, { localCache: memoryLocalCache() })
  connectFirestoreEmulator(db, HOST, Number(PORT))
  open.push(async () => {
    await terminate(db)
    await deleteApp(app)
  })
  return db
}

/** Unsubscribes every tracked listener, then closes every client opened since the last call (use in afterEach). */
export async function closeClients() {
  for (const unsubscribe of listening.splice(0)) unsubscribe()
  await Promise.all(open.splice(0).map((done) => done()))
}

/** Unique per call, so tests never share a document or a user's settings. */
export function uniqueId(prefix: string) {
  return `${prefix}${Date.now().toString(36)}${randomUUID().slice(0, 8)}`
}

/** The project ProjectListProvider.createProject builds. */
export function newProject(id: string, name = `Project ${id}`): Project {
  const now = new Date().toISOString()
  return {
    id,
    name,
    createdAt: now,
    updatedAt: now,
    workflow: [
      { id: 'backlog', name: 'Backlog', color: '#64748b', category: 'backlog', order: 0 },
      { id: 'dev', name: 'In Dev', color: '#3b82f6', category: 'active', order: 1 },
      { id: 'done', name: 'Done', color: '#22c55e', category: 'done', order: 2 },
    ],
    snapshots: [],
    settings: { gridSortNewestFirst: true, showWipWarnings: true, metricsPeriod: { kind: 'all' } },
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const DOCUMENTS = `http://${HOST_PORT}/v1/projects/${PROJECT_ID}/databases/(default)/documents`

/**
 * `spertcfd_settings/{uid}` as the SERVER holds it (null when absent), read
 * through the emulator's REST API with its rules-bypassing owner token. No SDK
 * client is involved, so there is no cache to go stale.
 *
 * Why not an SDK client (CI run 46069457476, 2026-11-27). Until then this read
 * went through one SDK reader per user, polled while the driver's write was in
 * flight. When a poll raced the first write of the document, the emulator
 * answered it out of order: "deleted", then CURRENT at a read time AFTER the
 * write's commit, then the document. The reader cached "absent" at that later
 * version, and from then on discarded every correct answer as older (the SDK
 * logs `Ignoring outdated watch update`, 49 to 50 times per failure). The
 * write had landed; the reader said null for the whole 5 s wait (P1's first
 * assertion), or `Failed to get document because the client is offline.` for
 * 10 s. On CI that was 5 of 9 ship-gate runs, and 3 of 32 runs of
 * project-prefs.test.tsx alone; locally, one round in 300 of a probe that
 * raced the two on purpose. The reader per user (v0.21.0, CI run 45112517962)
 * replaced a fresh client per read, which answered "offline" once; it also
 * made one wrong answer permanent.
 */
export const serverSettings = (uid: string) => serverDocument('spertcfd_settings', uid)

/** `spertcfd_projects/{id}` as the server holds it, read the same way. */
export const serverProject = (id: string) => serverDocument(PROJECTS_COL, id)

async function serverDocument(collection: string, id: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${DOCUMENTS}/${collection}/${encodeURIComponent(id)}`, {
    headers: { Authorization: 'Bearer owner' },
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`${collection}/${id}: HTTP ${res.status} ${await res.text()}`)
  const body = (await res.json()) as { fields?: Record<string, RestValue> }
  return decodeFields(body.fields)
}

/** Writes fields of a project as somebody else would, in one commit, past the rules (as `seedMembers` does). */
export async function patchProject(id: string, values: Record<string, unknown>) {
  const params = new URLSearchParams([...Object.keys(values), 'updatedAt'].map((f) => ['updateMask.fieldPaths', f]))
  const res = await fetch(`${DOCUMENTS}/${PROJECTS_COL}/${encodeURIComponent(id)}?${params}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: encodeFields({ ...values, updatedAt: new Date().toISOString() }) }),
  })
  if (!res.ok) throw new Error(`patchProject(${id}): HTTP ${res.status} ${await res.text()}`)
}

function encodeFields(fields: object): Record<string, RestValue> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, encodeValue(value)]))
}

function encodeValue(value: unknown): RestValue {
  if (typeof value === 'string') return { stringValue: value }
  if (typeof value === 'number') return { integerValue: String(value) }
  if (typeof value === 'boolean') return { booleanValue: value }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } }
  if (value && typeof value === 'object') return { mapValue: { fields: encodeFields(value) } }
  throw new Error(`patchProject: no encoding for ${JSON.stringify(value)}`)
}

/**
 * Adds `members.<uid>` keys to an existing project as the SERVER would (the
 * landing page's invitation functions, Admin SDK), not as any client may.
 *
 * Why not the owner's client (A-01 J1, 2026-12-05). The tier used to seed a
 * shared project with the owner's own `updateDoc` adding member keys. A-01's
 * Phase 2 rules refuse that: from a client, `members` may only shrink and
 * `owner` never moves, so every member addition goes through the landing
 * page's functions. Seeding through the emulator's REST API with its
 * rules-bypassing owner token keeps the fixtures independent of which rules
 * are loaded; the tests then exercise the app under those rules.
 *
 * One PATCH: `updateMask` names each `members.<uid>` key (backtick-quoted),
 * so nothing else on the document changes, and `currentDocument.exists` makes
 * a wrong id fail instead of creating a document. The call returns after the
 * commit, so awaiting it is the wait for any server read that follows.
 */
export async function seedMembers(projectId: string, members: Record<string, 'editor' | 'viewer'>) {
  const params = new URLSearchParams()
  for (const uid of Object.keys(members)) params.append('updateMask.fieldPaths', `members.\`${uid}\``)
  params.append('currentDocument.exists', 'true')
  const fields = Object.fromEntries(Object.entries(members).map(([uid, role]) => [uid, { stringValue: role }]))
  const res = await fetch(`${DOCUMENTS}/${PROJECTS_COL}/${encodeURIComponent(projectId)}?${params}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { members: { mapValue: { fields } } } }),
  })
  if (!res.ok) throw new Error(`seedMembers(${projectId}): HTTP ${res.status} ${await res.text()}`)
}

/** A REST `Value` of the kinds a settings document can hold, and the scalars beside them. */
type RestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { mapValue: { fields?: Record<string, RestValue> } }
  | { arrayValue: { values?: RestValue[] } }

/** A document's or map's fields as the SDK's `data()` gives them; an empty map has no `fields`. */
function decodeFields(fields: Record<string, RestValue> = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]))
}

/** Any other kind (a timestamp, say) throws: a guess would make the read differ from `data()` silently. */
function decodeValue(value: RestValue): unknown {
  if ('nullValue' in value) return null
  if ('booleanValue' in value) return value.booleanValue
  if ('stringValue' in value) return value.stringValue
  if ('integerValue' in value) return Number(value.integerValue)
  if ('doubleValue' in value) return value.doubleValue
  if ('mapValue' in value) return decodeFields(value.mapValue.fields)
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(decodeValue)
  throw new Error(`serverSettings: no decoding for ${JSON.stringify(value)}`)
}

/** Polls until `pred` holds or `ms` passes; returns whether it held. */
export async function waitFor(pred: () => boolean, ms = 10_000) {
  const until = Date.now() + ms
  while (!pred() && Date.now() < until) await sleep(20)
  return pred()
}

/** 'resolved', or 'rejected:<code>' — so a denial is asserted by its code. */
export function outcome(p: Promise<unknown>): Promise<string> {
  return p.then(
    () => 'resolved',
    (e: { code?: string }) => `rejected:${e.code ?? String(e)}`,
  )
}

/**
 * Counts what the driver reports when a listener is denied: the
 * `spert:project-access-revoked` event and its console.error line. A count
 * of zero means nothing only beside a test where it is not zero, which is
 * controls.test.ts's job.
 */
export function watchRevocations() {
  const revoked: string[] = []
  const onRevoked = (e: Event) => revoked.push((e as CustomEvent<{ id: string }>).detail.id)
  window.addEventListener('spert:project-access-revoked', onRevoked)
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  return {
    revoked,
    listenerErrors: () => errors.mock.calls.filter((c) => c[0] === 'onProjectChange listener error:').length,
    stop: () => {
      window.removeEventListener('spert:project-access-revoked', onRevoked)
      errors.mockRestore()
    },
  }
}
