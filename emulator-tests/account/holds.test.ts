// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What a close and an ending keep of unsent work in this browser. Names in
 * brackets are the design's.
 */
import { describe, expect, it, vi } from 'vitest'
import { isLanded, listHolds } from '@/lib/account/holds'
import { newProject, serverProject, sleep, uniqueId, waitFor } from '../helpers'
import { faults, gateBeforeCommit } from './faults'
import { alone, day, disconnected, driverOn, held, holdKeys, nameOnServer, onServer, slow, Tab, two, withLinks, via, watch, wire } from './tabs'

vi.mock('firebase/firestore', async (original) => (await import('./faults')).withFaults(await original()))

withLinks()

describe('a tab closes with work the account does not have', () => {
  it('one hold with all of it, and nothing of the project\'s own fields; no other account sees it [Q1close]', async () => {
    const { uid, db, p, tab } = await alone(wire, [day('01')], 'Close')
    wire.down()
    tab.adds('09', 9)
    await sleep(600)
    tab.adds('10', 10)
    expect(await tab.shuts(db)).toBe(1)
    expect(held(uid)).toEqual([{ name: 'Close', days: '01=1 09=9 10=10', shared: false, mayHaveLanded: false }])
    const [{ hold }] = listHolds(uid)
    expect(Object.keys(hold).sort()).toEqual(['at', 'fp', 'mayHaveLanded', 'name', 'project', 'shared', 'sourceId'])
    expect(['owner', 'members', 'schemaVersion', '_originRef', '_storageRef'].filter((f) => f in hold.project)).toEqual([])
    expect(held(uniqueId('other'))).toEqual([])
    expect(await onServer(p.id)).toBe('01=1')
  })

  it.each([['with an edit [R1hold]', true, '01=5'], ['without [control]', false, '01=1']])('a rename is in it, %s', async (_case, edits, days) => {
    const { uid, db, p, tab } = await alone(wire, [day('01', 1)])
    wire.down()
    if (edits) tab.sets('01', 5)
    await sleep(800)
    tab.renames('Renamed')
    await tab.shuts(db)
    expect(held(uid)).toMatchObject([{ name: 'Renamed', days }])
    expect(await nameOnServer(p.id)).toBe('Before')
  })

  it('a project whose create is out: marked as perhaps landed, until an edit follows it [Q1create]', async () => {
    const { uid, db, d } = await alone(wire, [])
    wire.down()
    const p = { ...newProject(uniqueId('p'), 'Fresh'), snapshots: [day('01')] }
    watch(d.createProject(p))
    const tab = await Tab.open(d, p.id)
    await sleep(300)
    d.closeHold()
    expect(held(uid)).toEqual([{ name: 'Fresh', days: '01=1', shared: false, mayHaveLanded: true }])
    tab.adds('02', 2)
    await tab.shuts(db)
    expect(held(uid)).toEqual([{ name: 'Fresh', days: '01=1 02=2', shared: false, mayHaveLanded: false }])
  })

  it.each([
    ['the create still out: held, and plainly not in the account [QC]', 450, 1],
    ['both answered: nothing [control]', 4500, 0],
  ])('an edit made while a create is on a slow link; %s', async (_case, wait, count) => {
    const { uid, db, d } = await alone(slow, [])
    slow.delay = 300
    const p = { ...newProject(uniqueId('p'), 'Fresh'), snapshots: [day('01')] }
    watch(d.createProject(p))
    const tab = await Tab.open(d, p.id)
    tab.adds('02', 2)
    await sleep(wait)
    expect(await tab.shuts(db)).toBe(count)
    slow.delay = 0
    await sleep(1000)
    expect(held(uid)).toEqual(count ? [{ name: 'Fresh', days: '01=1 02=2', shared: false, mayHaveLanded: false }] : [])
    expect(await onServer(p.id)).toBe(count ? '01=1' : '01=1 02=2')
  })

  it('a save handed over: marked, until a newer change follows it [S5wire]', async () => {
    const { uid, d, tab } = await alone(wire, [day('01')])
    const gate = gateBeforeCommit()
    tab.sets('01', 6)
    expect(await waitFor(() => gate.reached)).toBe(true)
    d.closeHold()
    expect(held(uid)).toMatchObject([{ days: '01=6', mayHaveLanded: true }])
    tab.adds('02', 2)
    d.closeHold()
    expect(held(uid)).toMatchObject([{ days: '01=6 02=2', mayHaveLanded: false }])
    gate.open()
  })

  it('a save that landed unanswered: the same [R3hold]', async () => {
    const { uid, p, d, tab } = await alone(wire, [day('01', 5)])
    faults.beforeCommit = () => wire.loseAnswer()
    tab.sets('01', 70)
    await sleep(1500)
    expect(await onServer(p.id)).toBe('01=70')
    d.closeHold()
    expect(held(uid)).toMatchObject([{ days: '01=70', mayHaveLanded: true }])
    tab.sets('01', 75)
    d.closeHold()
    expect(held(uid)).toMatchObject([{ days: '01=75', mayHaveLanded: false }])
  })

  it('storage is full: nothing is held, and nothing throws [Q1full]', async () => {
    const { uid, d, tab } = await alone(wire, [day('01')])
    wire.down()
    tab.sets('01', 4)
    await sleep(500)
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    try {
      expect(d.closeHold()).toBe(0)
    } finally {
      full.mockRestore()
    }
    expect(holdKeys(uid)).toEqual([])
  })

  it('the tab was only frozen: its hold goes once the account has the work [Q1bf]', async () => {
    const { uid, p, d, tab } = await alone(wire, [day('01')])
    wire.down()
    tab.sets('01', 6)
    await sleep(500)
    d.closeHold()
    expect(holdKeys(uid)).toHaveLength(1)
    wire.up()
    expect(await tab.settled()).toBe(true)
    expect(holdKeys(uid)).toEqual([])
    expect(await onServer(p.id)).toBe('01=6')
  })

  it('two tabs of one person: a hold each [R2]', async () => {
    const { uid, p } = await alone(wire, [day('01')])
    const [firstDb, secondDb] = [via(wire, uid), via(wire, uid)]
    const first = await Tab.open(driverOn(uid, firstDb), p.id)
    const second = await Tab.open(driverOn(uid, secondDb), p.id)
    await sleep(300)
    wire.down()
    first.adds('02', 2)
    second.adds('03', 3)
    await sleep(800)
    await first.shuts(firstDb)
    await second.shuts(secondDb)
    expect(held(uid).map((h) => h.days).sort()).toEqual(['01=1 02=2', '01=1 03=3'])
  })
})

it('an ending writes over the same tab\'s earlier hold, and Sign out anyway takes back only its own [Q1end]', async () => {
  const { uid, db, p, d, tab } = await alone(wire, [day('01')], 'End')
  wire.down()
  tab.adds('02', 2)
  await sleep(600)
  d.closeHold()
  tab.adds('03', 3)
  await sleep(300)
  d.endSession('keep')
  expect(held(uid)).toMatchObject([{ days: '01=1 02=2 03=3' }])
  await disconnected(db)
  wire.up()
  const later = await Tab.open(driverOn(uid, via(wire, uid)), p.id)
  wire.down()
  later.adds('04', 4)
  await sleep(600)
  later.d.closeHold()
  expect(holdKeys(uid)).toHaveLength(2)
  later.d.endSession('anyway')
  expect(held(uid)).toMatchObject([{ days: '01=1 02=2 03=3' }])
})

it('a hold of a settings change alone is not taken for landed [S6]', async () => {
  const { uid, db, p, tab } = await alone(wire, [day('01')])
  wire.down()
  tab.edits((shown) => ({ settings: { ...shown.settings, metricsPeriod: { kind: 'days', value: 14 } } }))
  await tab.shuts(db)
  wire.up()
  const [{ hold }] = listHolds(uid)
  const now = (await driverOn(uid, via(wire, uid)).loadProject(p.id))!
  expect(isLanded(hold, now)).toBe(false)
  expect(isLanded(hold, { ...now, settings: hold.project.settings })).toBe(true)
})

describe('the project is gone for the person who held work of it', () => {
  it.each([
    ...Array.from({ length: 20 }, (_, i) => ['deleted', i + 1] as const),
    ['removed from it', 1] as const,
    ['removed from it', 2] as const,
  ])('%s: the hold is there, marked as shared, and can become their own project [S9 %s]', async (how) => {
    const { p, ana, ben, benUid, benDb } = await two(wire, [day('01', 1)])
    wire.down()
    ben.sets('01', 5)
    await sleep(300)
    await ben.shuts(benDb)
    if (how === 'deleted') await ana.d.deleteProject(p.id)
    else await ana.d.removeCollaborator(p.id, benUid)
    wire.up()
    const back = driverOn(benUid, via(wire, benUid))
    expect(await back.loadProjectList()).toEqual([])
    expect(held(benUid)).toEqual([{ name: 'Shared', days: '01=5', shared: true, mayHaveLanded: false }])
    const copy = { ...listHolds(benUid)[0].hold.project, id: uniqueId('n') }
    await back.createProject(copy)
    expect(await onServer(copy.id)).toBe('01=5')
    expect((await serverProject(copy.id))?.owner).toBe(benUid)
  })
})
