// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

// v0.25.2: a role change never brings back a member removed since the
// sharing window read the project. The window used to write its whole copy
// of `members` with merge; `changeMemberRole` reads fresh in a transaction
// and writes `members.<uid>` only. Through the real driver, under the
// deployed rules.
import { describe, it, expect, beforeEach, afterEach, inject } from 'vitest'
import { doc, getDoc, setDoc } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { createFirestoreDriver } from '@/lib/firestore-driver'
import { PROJECTS_COL } from '@/lib/firestore-helpers'
import type { StorageDriver } from '@/lib/storage-driver'
import type { Project } from '@/types'
import { client, closeClients, newProject, outcome, seedMembers, uniqueId } from './helpers'

let ownerUid: string
let editorUid: string
let viewerUid: string
let ownerDb: Firestore
let owner: StorageDriver
/** The same owner on another device: removes a member while the first holds an older copy. */
let ownerElsewhere: StorageDriver
let editor: StorageDriver
let shared: Project

/** `members` as the server holds it, read by the owner. */
async function serverMembers(): Promise<Record<string, string>> {
  const fresh = await getDoc(doc(client(ownerUid), PROJECTS_COL, shared.id))
  return fresh.data()?.members as Record<string, string>
}

beforeEach(async () => {
  ;[ownerUid, editorUid, viewerUid] = [uniqueId('owner'), uniqueId('editor'), uniqueId('viewer')]
  ownerDb = client(ownerUid)
  owner = createFirestoreDriver(ownerUid, ownerDb)
  ownerElsewhere = createFirestoreDriver(ownerUid, client(ownerUid))
  editor = createFirestoreDriver(editorUid, client(editorUid))
  shared = newProject(uniqueId('p'), 'Shared')
  await owner.createProject(shared)
  await seedMembers(shared.id, { [editorUid]: 'editor', [viewerUid]: 'viewer' })
})

afterEach(closeClients)

describe('changeMemberRole', () => {
  // Rules-aware (A-01 J1). Under the rules pinned at landing 7fd3006 (md5
  // e4bd028b…) the owner's client may add a members key, so the old window's
  // whole-map merge brings a removed member back: the hazard changeMemberRole
  // exists for. A-01's Phase 2 rules let a client only shrink `members`, so
  // the server refuses that write and the member stays out. Any pin other than
  // e4bd028b… is expected to carry Phase 2. A future pin to rules WITHOUT
  // Phase 2 turns this red; that pin bump is a deliberate PR, and the A-01
  // landing PR is the next rules change by the one-writer rule, so the alarm
  // is the right outcome. J2 (the pin bump) may drop the first branch.
  const PRE_A01_RULES_MD5 = 'e4bd028b41d170f05b8bbd2ec25e6389'

  it('control: the old whole-map merge write brings a removed member back under 7fd3006\'s rules, and is refused under A-01\'s', async () => {
    const stale = (await owner.loadProject(shared.id))!.members!
    expect(stale).toHaveProperty(viewerUid, 'viewer') // fixture: the window's copy holds the viewer
    await ownerElsewhere.removeCollaborator(shared.id, viewerUid)
    expect(await serverMembers()).not.toHaveProperty(viewerUid)

    const written = await outcome(setDoc(
      doc(ownerDb, PROJECTS_COL, shared.id),
      { members: { ...stale, [editorUid]: 'viewer' } },
      { merge: true },
    ))
    if (inject('rulesLoaded').md5 === PRE_A01_RULES_MD5) {
      expect(written).toBe('resolved')
      expect(await serverMembers()).toHaveProperty(viewerUid, 'viewer')
    } else {
      expect(written).toBe('rejected:permission-denied')
      expect(await serverMembers()).toEqual({ [ownerUid]: 'owner', [editorUid]: 'editor' })
    }
  })

  it('changes the role and leaves out a member removed since the window read it', async () => {
    await owner.loadProject(shared.id) // the window's copy, still holding the viewer
    await ownerElsewhere.removeCollaborator(shared.id, viewerUid)

    expect(await outcome(owner.changeMemberRole(shared.id, editorUid, 'viewer'))).toBe('resolved')
    expect(await serverMembers()).toEqual({ [ownerUid]: 'owner', [editorUid]: 'viewer' })
  })

  it('refuses when the target is the member removed, and does not bring them back', async () => {
    await owner.loadProject(shared.id)
    await ownerElsewhere.removeCollaborator(shared.id, viewerUid)

    await expect(owner.changeMemberRole(shared.id, viewerUid, 'editor')).rejects.toThrow(
      'This person is no longer on the project, so their role was not changed.',
    )
    expect(await serverMembers()).toEqual({ [ownerUid]: 'owner', [editorUid]: 'editor' })
  })

  it('keeps a member added after the window read it', async () => {
    await owner.loadProject(shared.id)
    const laterUid = uniqueId('later')
    await seedMembers(shared.id, { [laterUid]: 'viewer' })

    expect(await outcome(owner.changeMemberRole(shared.id, editorUid, 'viewer'))).toBe('resolved')
    expect(await serverMembers()).toEqual({
      [ownerUid]: 'owner',
      [editorUid]: 'viewer',
      [viewerUid]: 'viewer',
      [laterUid]: 'viewer',
    })
  })

  it('refuses an editor, and nothing changes', async () => {
    await expect(editor.changeMemberRole(shared.id, viewerUid, 'editor')).rejects.toThrow()
    expect(await serverMembers()).toEqual({
      [ownerUid]: 'owner',
      [editorUid]: 'editor',
      [viewerUid]: 'viewer',
    })
  })
})
