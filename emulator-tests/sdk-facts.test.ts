// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// What the real SDK does with a device's own writes, and what the driver makes
// of it. The unit tier's fake Firestore (src/lib/__tests__/fake-account.ts)
// delivers nothing at an acknowledgement and brings a transaction's own commit
// back by the listener; this file pins both facts, so the fake can be checked
// against them.
import { doc, onSnapshot, runTransaction, setDoc } from 'firebase/firestore'
import { it, expect, afterEach } from 'vitest'
import { createFirestoreDriver } from '@/lib/firestore-driver'
import { PROJECTS_COL } from '@/lib/firestore-helpers'
import { client, closeClients, newProject, sleep, track, uniqueId, waitFor } from './helpers'

afterEach(closeClients)

/** What a plain listener hears of a project's name, and whether the write was still pending. */
async function namesHeard(uid: string) {
  const db = client(uid)
  const p = newProject(uniqueId('p'), 'Original')
  await createFirestoreDriver(uid, db).createProject(p)
  const ref = doc(db, PROJECTS_COL, p.id)
  const heard: string[] = []
  track(onSnapshot(ref, (s) => { heard.push(`${s.data()?.name}${s.metadata.hasPendingWrites ? ' (pending)' : ''}`) }))
  expect(await waitFor(() => heard.length === 1)).toBe(true) // the listener is live
  return { db, ref, heard }
}

it("a plain write is heard by the device's own listener at once, as pending, and its acknowledgement brings nothing", async () => {
  const { ref, heard } = await namesHeard(uniqueId('u'))
  await setDoc(ref, { name: 'Saved here' }, { mergeFields: ['name'] })
  await sleep(1000)
  expect(heard).toEqual(['Original', 'Saved here (pending)'])
})

it("a transaction's write is heard by the device's own listener once, from the server", async () => {
  const { db, ref, heard } = await namesHeard(uniqueId('u'))
  await runTransaction(db, async (tx) => {
    await tx.get(ref)
    tx.set(ref, { name: 'Saved here' }, { mergeFields: ['name'] })
  })
  await sleep(1000)
  expect(heard).toEqual(['Original', 'Saved here'])
})

it("the driver gives a device its own edit before it is saved, then nothing older; another device's save is heard", async () => {
  const uid = uniqueId('u')
  const here = createFirestoreDriver(uid, client(uid))
  const p = newProject(uniqueId('p'), 'Original')
  await here.createProject(p)

  const delivered: string[] = []
  const unsubscribe = track(here.onProjectChange(p.id, (x) => { if (x) delivered.push(x.name) }))
  expect(await waitFor(() => delivered.length >= 1)).toBe(true) // the listener is live
  expect(new Set(delivered)).toEqual(new Set(['Original']))

  await here.saveProject({ ...p, name: 'Saved here' }, p)
  await sleep(1000)
  const elsewhere = createFirestoreDriver(uid, client(uid))
  const there = (await elsewhere.loadProject(p.id))!
  expect(there.name).toBe('Saved here') // it did land
  expect(delivered.at(-1)).toBe('Saved here')
  expect(delivered.lastIndexOf('Original')).toBeLessThan(delivered.indexOf('Saved here'))

  await elsewhere.saveProject({ ...there, name: 'Saved elsewhere' }, there)
  expect(await waitFor(() => delivered.at(-1) === 'Saved elsewhere')).toBe(true)
  unsubscribe()
})
