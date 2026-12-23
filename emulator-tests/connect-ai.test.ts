// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// Connect AI under the deployed rules (v0.28.0): what the app writes is accepted, signed out and signed in; one field
// more is refused; and the size the app works out for a copy against what Firestore itself takes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { doc, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore'
import { createSampleProject } from '@/lib/sample-data'
import type { Project } from '@/types'
import { buildCopy } from '@/lib/connect-ai/copy'
import { COPY_LIMIT_BYTES, documentSize } from '@/lib/connect-ai/copy-size'
import { sameCreatedAt } from '@/lib/connect-ai/record'
import {
  createSession, deleteCopy, readSession, sendCopy, sendHeartbeat, watchSession, type SessionNews,
} from '@/lib/connect-ai/server'
import { client, closeClients, outcome, signedOutClient, track, uniqueId, waitFor } from './helpers'

const place = vi.hoisted(() => ({ db: null as unknown }))
vi.mock('@/lib/account/instance', () => ({ currentDb: () => place.db }))

const DOCUMENTS = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${process.env.GCLOUD_PROJECT}/databases/(default)/documents`
const OWNER = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }
/** What the server holds, past the rules; null when there is none. */
async function onServer(path: string): Promise<Record<string, Record<string, unknown>> | null> {
  const res = await fetch(`${DOCUMENTS}/${path}`, { headers: OWNER })
  return res.status === 404 ? null : (await res.json()).fields
}
/** As the relay does. */
const patch = (id: string, name: string, value: object) =>
  fetch(`${DOCUMENTS}/anonymous_sessions/${id}?updateMask.fieldPaths=${name}`, {
    method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: { [name]: value } }),
  })
const remove = (id: string) => fetch(`${DOCUMENTS}/anonymous_sessions/${id}`, { method: 'DELETE', headers: OWNER })

const db = () => place.db as Firestore
const project: Project = createSampleProject()
const ref = (id: string) => doc(db(), 'anonymous_sessions', id)
const copyRef = (id: string) => doc(db(), 'anonymous_sessions', id, 'snapshot', 'current')
const inAWeek = () => new Date(Date.now() + 7 * 24 * 3_600_000)

let id: string
beforeEach(() => {
  id = crypto.randomUUID()
  place.db = signedOutClient()
})
afterEach(closeClients)

describe.each([
  ['signed out', () => signedOutClient()],
  ['signed in', () => client(uniqueId('ana'))],
])('%s', (_who, browser) => {
  it('a session, its heartbeats, a copy, a closed copy and the copy\'s delete are accepted', async () => {
    place.db = browser()
    const createdAt = await createSession(id, 'random-for-the-session')
    const session = (await onServer(`anonymous_sessions/${id}`))!
    expect(Object.keys(session).sort()).toEqual([
      'appId', 'appVersion', 'browserConnectedAt', 'consentRead', 'consentWrite', 'createdAt', 'expiresAt', 'lastActiveAt', 'lastSeq', 'openProductId',
    ])
    expect([session.appId.stringValue, session.consentRead.booleanValue, session.consentWrite.booleanValue]).toEqual(['cfd', true, false])

    const paired = { id: 'random-for-the-session', name: project.name }
    await sendCopy(id, buildCopy(project, paired, id))
    const copy = (await onServer(`anonymous_sessions/${id}/snapshot/current`))!
    expect(Object.keys(copy).sort()).toEqual(['expiresAt', 'project', 'updatedAt'])
    await sendCopy(id, buildCopy(null, paired, id))
    expect(JSON.stringify(await onServer(`anonymous_sessions/${id}/snapshot/current`))).not.toContain('workflow')

    await sendHeartbeat(id)
    const after = (await onServer(`anonymous_sessions/${id}`))!
    const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(session[k]))
    expect(changed.sort()).toEqual(['browserConnectedAt', 'expiresAt', 'lastActiveAt']) // never openProductId

    await deleteCopy(id)
    expect(await onServer(`anonymous_sessions/${id}/snapshot/current`)).toBeNull()
    await deleteCopy(id) // again, as a retry does

    // The time a reload compares is the one kept in this browser as text.
    const found = (await readSession(id))!
    expect(sameCreatedAt(found.createdAt, JSON.parse(JSON.stringify(createdAt)))).toBe(true)
    expect([found.expired, found.pairing]).toEqual([false, null])
  })
})

describe('refused', () => {
  const fields = () => ({
    createdAt: serverTimestamp(), lastActiveAt: serverTimestamp(), browserConnectedAt: serverTimestamp(), expiresAt: inAWeek(),
    openProductId: 'x', consentWrite: false, consentRead: true, lastSeq: 0, appVersion: '0.28.0', appId: 'cfd',
  })

  it('a session with an eleventh field, or with one missing; the ten alone are taken', async () => {
    expect(await outcome(setDoc(ref(id), { ...fields(), projectName: 'x' }))).toBe('rejected:permission-denied')
    const { appVersion: _one, ...nine } = fields()
    expect(await outcome(setDoc(ref(id), nine))).toBe('rejected:permission-denied')
    expect(await outcome(setDoc(ref(id), fields()))).toBe('resolved')
  })

  it('a copy with an extra field, and any copy or heartbeat for a session that is gone', async () => {
    await createSession(id, 'x')
    const copy = buildCopy(project, { id: 'x', name: 'x' }, id)
    const times = { updatedAt: serverTimestamp(), expiresAt: inAWeek() }
    expect(await outcome(setDoc(copyRef(id), { project: copy, ...times, owner: 'ana' }))).toBe('rejected:permission-denied')
    expect(await outcome(setDoc(copyRef(id), { project: copy, ...times }))).toBe('resolved')
    await remove(id)
    expect(await outcome(sendCopy(id, copy))).toBe('rejected:permission-denied')
    expect(['rejected:permission-denied', 'rejected:not-found']).toContain(await outcome(sendHeartbeat(id)))
    expect(await outcome(deleteCopy(id))).toBe('resolved')
  })

  it('a heartbeat more than 30 days after the start', async () => {
    await createSession(id, 'x')
    await patch(id, 'createdAt', { timestampValue: new Date(Date.now() - 31 * 24 * 3_600_000).toISOString() })
    expect(await outcome(sendHeartbeat(id))).toBe('rejected:permission-denied')
  })

  it('control: the rules themselves would let a browser change openProductId, so only the app holds that', async () => {
    await createSession(id, 'x')
    expect(await outcome(updateDoc(ref(id), { openProductId: 'y' }))).toBe('resolved')
  })
})

it('the session is followed: an assistant, a pairing, and the end', async () => {
  const createdAt = await createSession(id, 'x')
  let news: SessionNews | null = null
  track(watchSession(id, createdAt, (n) => { news = n }))
  await waitFor(() => news !== null)
  expect(news).toEqual({ gone: false, assistant: false, pairing: null })
  await patch(id, 'aiLastSeenAt', { timestampValue: new Date().toISOString() })
  await waitFor(() => news!.assistant)
  await patch(id, 'tokenHash', { stringValue: 'made-up' })
  await waitFor(() => news!.pairing === 'made-up')
  await remove(id)
  await waitFor(() => news!.gone)
})

describe('the size', () => {
  const big = (rows: number): Project => ({
    ...project,
    snapshots: Array.from({ length: rows }, (_, i) => ({
      date: new Date(Date.UTC(2000, 0, 1 + i)).toISOString().slice(0, 10),
      counts: Object.fromEntries(project.workflow.map((s, at) => [s.id, i + at])),
    })),
  })

  it('the largest copy the app makes is taken', async () => {
    await createSession(id, 'x')
    const copy = buildCopy({
      ...big(5_000),
      workflow: Array.from({ length: 16 }, (_, i) => ({
        id: `state-${i}`, name: `State ${i}`, color: '#64748b', order: i,
        category: i === 0 ? 'backlog' as const : i === 15 ? 'done' as const : 'active' as const,
      })),
      snapshots: big(5_000).snapshots.map((s, i) => ({ ...s, counts: Object.fromEntries(Array.from({ length: 16 }, (_, at) => [`state-${at}`, i + at])) })),
    }, { id: 'x', name: 'x' }, id)
    const size = documentSize(copy, id)
    expect(size).toBeLessThanOrEqual(COPY_LIMIT_BYTES)
    expect(size).toBeGreaterThan(COPY_LIMIT_BYTES - 1_000)
    expect(await outcome(sendCopy(id, copy))).toBe('resolved')
  })

  it('the formula is Firestore\'s, to the byte, at Firestore\'s own limit', async () => {
    await createSession(id, 'x')
    const send = (value: unknown) => outcome(setDoc(copyRef(id), { project: value, updatedAt: serverTimestamp(), expiresAt: inAWeek() }))
    /** The largest document taken, by the app's formula, with `value` filled up by one long text. */
    async function largest(value: object): Promise<number> {
      const sized = (n: number) => ({ ...value, pad: 'x'.repeat(n) })
      const base = documentSize(sized(0), id)
      let [taken, refused] = [900_000 - base, 1_200_000 - base]
      expect(await send(sized(taken))).toBe('resolved')
      expect(await send(sized(refused))).not.toBe('resolved')
      while (refused - taken > 1) {
        const middle = Math.floor((taken + refused) / 2)
        if (await send(sized(middle)) === 'resolved') taken = middle
        else refused = middle
      }
      return base + taken
    }
    const measured = [await largest({}), await largest(buildCopy(big(3_000), { id: 'x', name: 'x' }, id))]
    expect(measured).toEqual([1_048_576, 1_048_576])
  }, 60_000)
})
