// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** What the SDK gives while the account cannot be reached, and what the driver makes of it. */
import { describe, expect, it } from 'vitest'
import { doc, getDocFromServer, onSnapshot, runTransaction, type DocumentReference, type Firestore } from 'firebase/firestore'
import { PROJECTS_COL } from '@/lib/firestore-helpers'
import { client, newProject, patchProject, seedMembers, sleep, uniqueId, waitFor } from '../helpers'
import { driverOn, withLinks, via, wire } from './tabs'

withLinks()

describe('the project list, on a page just opened', () => {
  it.each([['the network is down: nothing is delivered [listfromcache]', true], ['the network is up [control]', false]])('%s', async (_case, cut) => {
    const uid = uniqueId('u')
    const seed = driverOn(uid, client(uid))
    await seed.createProject(newProject(uniqueId('p'), 'One'))
    await seed.createProject(newProject(uniqueId('p'), 'Two'))
    if (cut) wire.down()
    const lists: string[] = []
    const un = driverOn(uid, via(wire, uid)).onProjectListChange((list) => lists.push(list.map((p) => p.name).sort().join()))
    // The SDK answers an unreached query from its empty cache after 10 s.
    if (cut) await sleep(13_000)
    else expect(await waitFor(() => lists.at(-1) === 'One,Two')).toBe(true)
    un()
    if (cut) expect(lists).toEqual([])
  })
})

/** A transaction that only reads: the driver's instrument for "is it really gone?" and for a listener behind its save. */
function readOnly(db: Firestore, ref: DocumentReference, between?: () => Promise<unknown>) {
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref)
    await between?.()
    return snap
  }, { maxAttempts: 1 }).then((snap) => (snap.exists() ? `"${snap.data()!.name}"` : 'absent'), (e: { code: string }) => e.code)
}

describe('a transaction that only reads [sdkfacts]', () => {
  it('is answered by role, and refused when the document changed under it', async () => {
    const [owner, editor, viewer, stranger] = ['o', 'e', 'v', 'x'].map(uniqueId)
    const p = newProject(uniqueId('p'), 'one')
    await driverOn(owner, client(owner)).createProject(p)
    await seedMembers(p.id, { [editor]: 'editor', [viewer]: 'viewer' })
    const as = (uid: string, id = p.id) => {
      const db = client(uid)
      return [db, doc(db, PROJECTS_COL, id)] as const
    }
    expect(await readOnly(...as(owner))).toBe('"one"')
    expect(await readOnly(...as(editor))).toBe('"one"')
    expect(await readOnly(...as(viewer))).toBe('"one"')
    expect(await readOnly(...as(stranger))).toBe('permission-denied')
    expect(await readOnly(...as(editor, `none-${p.id}`))).toBe('permission-denied')
    expect(await readOnly(...as(editor), () => patchProject(p.id, { name: 'two' }))).toBe('failed-precondition')
  })

  it('reads the server itself, where a listener is attached', async () => {
    const uid = uniqueId('u')
    const p = newProject(uniqueId('p'), 'one')
    await driverOn(uid, client(uid)).createProject(p)
    const db = client(uid)
    const ref = doc(db, PROJECTS_COL, p.id)
    const heard: string[] = []
    const un = onSnapshot(ref, (snap) => heard.push(snap.data()?.name))
    expect(await waitFor(() => heard.length > 0)).toBe(true)
    await patchProject(p.id, { name: 'two' })
    const [, read] = await Promise.all([getDocFromServer(ref), readOnly(db, ref)])
    un()
    expect(read).toBe('"two"')
  })
})
