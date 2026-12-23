// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// v0.25.7 (A-01): Leave project through the REAL driver, under the pinned
// rules. The write is a transaction ending in exactly
// `members.<uid>: deleteField()`; the Leave rule (landing c45ff63) allows it
// for a member who is not the owner and refuses any other affected key.
import { describe, it, expect, beforeEach, afterEach, inject } from 'vitest'
import { deleteField, doc, getDoc, runTransaction } from 'firebase/firestore'
import { createFirestoreDriver } from '@/lib/firestore-driver'
import { PROJECTS_COL } from '@/lib/firestore-helpers'
import { LeaveRefusedError } from '@/lib/leave-project'
import type { StorageDriver } from '@/lib/storage-driver'
import type { Project } from '@/types'
import { client, closeClients, newProject, outcome, seedMembers, sleep, track, uniqueId, waitFor, watchRevocations } from './helpers'

// Rules-aware, as member-role.test.ts (A-01 J1). Under the rules pinned at
// landing 7fd3006 (md5 e4bd028b…) there is no Leave rule: a non-owner may not
// touch `members`, so every Leave is refused. Any other pin is expected to
// carry A-01's Leave rule (c45ff63, md5 d49cb13b…). J2 (the pin bump) may drop
// the first branch.
const PRE_A01_RULES_MD5 = 'e4bd028b41d170f05b8bbd2ec25e6389'
const preA01 = () => inject('rulesLoaded').md5 === PRE_A01_RULES_MD5

let ownerUid: string
let editorUid: string
let viewerUid: string
let owner: StorageDriver
let editor: StorageDriver
let viewer: StorageDriver
let shared: Project

/** The project as the server holds it, read by the owner. */
async function serverProject(): Promise<Record<string, unknown>> {
  const fresh = await getDoc(doc(client(ownerUid), PROJECTS_COL, shared.id))
  return fresh.data() as Record<string, unknown>
}

beforeEach(async () => {
  ;[ownerUid, editorUid, viewerUid] = [uniqueId('owner'), uniqueId('editor'), uniqueId('viewer')]
  owner = createFirestoreDriver(ownerUid, client(ownerUid))
  editor = createFirestoreDriver(editorUid, client(editorUid))
  viewer = createFirestoreDriver(viewerUid, client(viewerUid))
  shared = newProject(uniqueId('p'), 'Shared')
  await owner.createProject(shared)
  await seedMembers(shared.id, { [editorUid]: 'editor', [viewerUid]: 'viewer' })
})

afterEach(closeClients)

describe('leaveProject', () => {
  it('an editor leaves: only their own key goes (refused under 7fd3006, which has no Leave rule)', async () => {
    const before = await serverProject()
    const result = await outcome(editor.leaveProject(shared.id))
    const after = await serverProject()
    if (preA01()) {
      expect(result).toBe('rejected:permission-denied')
      expect(after).toEqual(before)
    } else {
      expect(result).toBe('resolved')
      expect(after.members).toEqual({ [ownerUid]: 'owner', [viewerUid]: 'viewer' })
      // Nothing else changed: no updatedAt, no owner.
      expect({ ...after, members: undefined }).toEqual({ ...before, members: undefined })
    }
  })

  it('a viewer leaves the same way', async () => {
    const result = await outcome(viewer.leaveProject(shared.id))
    const members = (await serverProject()).members
    if (preA01()) {
      expect(result).toBe('rejected:permission-denied')
      expect(members).toEqual({ [ownerUid]: 'owner', [editorUid]: 'editor', [viewerUid]: 'viewer' })
    } else {
      expect(result).toBe('resolved')
      expect(members).toEqual({ [ownerUid]: 'owner', [editorUid]: 'editor' })
    }
  })

  it('the owner field is refused by the driver, in words, before any write, under any rules', async () => {
    const err = await owner.leaveProject(shared.id).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LeaveRefusedError)
    expect((err as LeaveRefusedError).kind).toBe('owner')
    expect((await serverProject()).members).toEqual({ [ownerUid]: 'owner', [editorUid]: 'editor', [viewerUid]: 'viewer' })
  })

  it('control: the same Leave carrying a second field (updatedAt) is refused under any rules', async () => {
    const db = client(editorUid)
    const ref = doc(db, PROJECTS_COL, shared.id)
    const result = await outcome(runTransaction(db, async (tx) => {
      await tx.get(ref)
      tx.update(ref, { [`members.${editorUid}`]: deleteField(), updatedAt: new Date().toISOString() })
    }))
    expect(result).toBe('rejected:permission-denied')
    expect((await serverProject()).members).toHaveProperty(editorUid, 'editor')
  })

  it('a second Leave by someone already gone is refused, and changes nothing', async () => {
    if (preA01()) return // the first Leave is itself refused there
    await editor.leaveProject(shared.id)
    const again = await outcome(createFirestoreDriver(editorUid, client(editorUid)).leaveProject(shared.id))
    // The rules refuse a non-member's read before the driver's own check runs.
    expect(again).toBe('rejected:permission-denied')
    expect((await serverProject()).members).toEqual({ [ownerUid]: 'owner', [viewerUid]: 'viewer' })
  })

  it('hold-and-release on the real SDK: a save waiting at the Leave is never written after it is made, and is written after it is refused', async () => {
    void editor.saveProject({ ...shared, name: 'Renamed just before leaving' }, shared)
    const result = await outcome(editor.leaveProject(shared.id))
    await sleep(600) // three debounce periods
    const name = (await serverProject()).name
    if (preA01()) {
      expect(result).toBe('rejected:permission-denied')
      expect(name).toBe('Renamed just before leaving')
    } else {
      expect(result).toBe('resolved')
      expect(name).toBe('Shared')
    }
  })

  it('the open project\'s listener after a Leave: refused once the Leave is made, reported as revoked', async () => {
    const watch = watchRevocations()
    try {
      let snapshots = 0
      track(editor.onProjectChange(shared.id, () => { snapshots++ }))
      expect(await waitFor(() => snapshots > 0)).toBe(true) // the listen is established
      const result = await outcome(editor.leaveProject(shared.id))
      if (preA01()) {
        expect(result).toBe('rejected:permission-denied')
        await sleep(500)
        expect(watch.revoked).toEqual([])
      } else {
        expect(result).toBe('resolved')
        expect(await waitFor(() => watch.revoked.length > 0)).toBe(true)
        expect(watch.revoked).toEqual([shared.id])
      }
    } finally {
      watch.stop()
    }
  })
})
