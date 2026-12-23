// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** One person's saves through a cut link, and answers that refuse. Names in brackets are the design's. */
import { describe, expect, it, vi } from 'vitest'
import { newProject, serverProject, sleep, uniqueId, waitFor } from '../helpers'
import { faults, refuseAtGate } from './faults'
import { alone, day, driverOn, nameOnServer, onServer, Tab, two, withLinks, via, watch, wire } from './tabs'

vi.mock('firebase/firestore', async (original) => (await import('./faults')).withFaults(await original()))

withLinks()

describe('offline', () => {
  it('a rename waits, and is made on return [P3]', async () => {
    const { p, tab } = await alone(wire, [])
    wire.down()
    const rename = tab.renames('Renamed')
    await sleep(3000)
    expect(rename.v).toBe('pending')
    wire.up()
    expect(await tab.settled()).toBe(true)
    expect(rename.v).toBe('resolved')
    expect(await nameOnServer(p.id)).toBe('Renamed')
  })

  it('two renames: the last one [R7]', async () => {
    const { p, tab } = await alone(wire, [day('01')], 'A')
    wire.down()
    tab.renames('B')
    await sleep(1000)
    tab.renames('C')
    await sleep(1500)
    wire.up()
    expect(await tab.settled()).toBe(true)
    expect(await nameOnServer(p.id)).toBe('C')
    expect(tab.named).toEqual([])
  })

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('a project made and edited offline arrives with its edit [P1 %s]', async () => {
    const { d } = await alone(wire, [])
    wire.down()
    const p = { ...newProject(uniqueId('p'), 'made offline'), snapshots: [day('01')] }
    const create = watch(d.createProject(p))
    const tab = await Tab.open(d, p.id)
    await sleep(300)
    const save = tab.adds('02', 4)
    await sleep(1200)
    wire.up()
    expect(await waitFor(() => create.v !== 'pending' && save.v !== 'pending', 30_000)).toBe(true)
    expect([create.v, save.v]).toEqual(['resolved', 'resolved'])
    expect(await onServer(p.id)).toBe('01=1 02=4')
  })

  it.each([['opened again [R6]', true], ['left open [control]', false]])('a project made and edited offline, then %s and edited: all three days', async (_case, again) => {
    const { d } = await alone(wire, [])
    wire.down()
    const p = { ...newProject(uniqueId('p'), 'r6'), snapshots: [day('01')] }
    const create = watch(d.createProject(p))
    let tab = await Tab.open(d, p.id)
    tab.adds('02', 2)
    await sleep(600)
    if (again) {
      tab.close()
      tab = await Tab.open(d, p.id)
      expect(tab.cells).toBe('01=1 02=2')
    }
    tab.adds('03', 3)
    await sleep(1000)
    wire.up()
    expect(await waitFor(() => create.v !== 'pending', 30_000)).toBe(true)
    expect(await tab.settled()).toBe(true)
    expect(await onServer(p.id)).toBe('01=1 02=2 03=3')
    expect(tab.cells).toBe('01=1 02=2 03=3')
  })

  it('after an ending nothing is sent, and no `online` listener is left [Q8stop]', async () => {
    const online = { added: 0, removed: 0 }
    const add = vi.spyOn(window, 'addEventListener')
    const remove = vi.spyOn(window, 'removeEventListener')
    const { p, d, tab } = await alone(wire, [day('01')])
    wire.down()
    tab.sets('01', 3)
    await sleep(2000)
    const { held } = d.endSession('keep')
    const before = faults.started
    wire.up()
    window.dispatchEvent(new Event('online'))
    await sleep(4000)
    online.added = add.mock.calls.filter(([type]) => type === 'online').length
    online.removed = remove.mock.calls.filter(([type]) => type === 'online').length
    add.mockRestore()
    remove.mockRestore()
    expect(held).toEqual([p.id])
    expect(faults.started - before).toBe(0)
    expect(online.added).toBeGreaterThan(0)
    expect(online.removed).toBe(online.added)
    expect(await onServer(p.id)).toBe('01=1')
  })
})

describe('refused for good', () => {
  it('a rename made while a save fails stands; the save goes, by name [RG]', async () => {
    const { p, tab } = await alone(wire, [day('01', 1)])
    faults.fail = 4
    const save = tab.sets('01', 5)
    expect(await waitFor(() => faults.fail === 0, 20_000)).toBe(true)
    const gate = refuseAtGate('invalid-argument')
    expect(await waitFor(() => gate.reached, 20_000)).toBe(true)
    const rename = tab.renames('Renamed')
    await sleep(100)
    gate.open()
    expect(await tab.settled()).toBe(true)
    expect([save.v, rename.v]).toEqual(['rejected:invalid-argument', 'resolved'])
    expect([await nameOnServer(p.id), tab.shown.name]).toEqual(['Renamed', 'Renamed'])
    expect(await onServer(p.id)).toBe('01=1')
    expect(tab.named).toEqual(['invalid-argument:the save'])
  })

  it('the same, and the fifth attempt is a real one [control]', async () => {
    const { p, tab } = await alone(wire, [day('01', 1)])
    faults.fail = 4
    tab.sets('01', 5)
    await waitFor(() => faults.fail === 0, 20_000)
    tab.renames('Renamed')
    expect(await tab.settled()).toBe(true)
    expect(await nameOnServer(p.id)).toBe('Renamed')
    expect(await onServer(p.id)).toBe('01=5')
    expect(tab.named).toEqual([])
  })

  it('a day added behind it is saved; after a give-up with nothing behind it, nothing is unsent [Q10]', async () => {
    const { p, d, tab } = await alone(wire, [day('01', 1)])
    const gate = refuseAtGate('invalid-argument')
    tab.sets('01', 50)
    expect(await waitFor(() => gate.reached)).toBe(true)
    tab.adds('02', 2)
    await sleep(50)
    gate.open()
    expect(await tab.settled()).toBe(true)
    expect(tab.named).toEqual(['invalid-argument:the save'])
    expect(await onServer(p.id)).toBe('01=1 02=2')
    expect(tab.cells).toBe('01=1 02=2')

    refuseAtGate('invalid-argument').open()
    tab.sets('01', 60)
    expect(await waitFor(() => tab.named.length === 2)).toBe(true)
    expect(d.isUnsent(p.id)).toBe(false)
    expect(d.closeHold()).toBe(0)
    expect(tab.cells).toBe('01=1 02=2')
  })
})

describe('a Leave', () => {
  it.each([
    ['answered', 'nothing', 'resolved', false],
    ['it lands, its answer is lost, the network returns: made', 'lost, then up', 'resolved', false],
    ['it never left, and the network returns: made', 'cut, then up', 'resolved', false],
    ['it never left, and the next try is refused: not made', 'cut, then refused', 'rejected:permission-denied', true],
    ['refused: not made', 'refused', 'rejected:permission-denied', true],
    ['it never left, and the network stays down: not made', 'cut', 'rejected:not reached', true],
    ['it lands, and the network stays down: it says it was not made (R-CFD-25)', 'lost', 'rejected:not reached', false],
  ] as const)('%s', async (_case, fault, want, stillMember) => {
    const { p, ben, benDb, benUid } = await two(wire, [day('01')])
    faults.db = benDb
    const refuse = () => { throw Object.assign(new Error('injected'), { code: 'permission-denied' }) }
    faults.beforeCommit = {
      nothing: null,
      lost: () => wire.loseAnswer(),
      cut: () => wire.down(),
      refused: refuse,
      'lost, then up': () => {
        wire.loseAnswer()
        setTimeout(() => wire.up(), 600)
      },
      'cut, then up': () => {
        wire.down()
        setTimeout(() => wire.up(), 300)
      },
      'cut, then refused': () => {
        wire.down()
        setTimeout(() => {
          wire.up()
          faults.beforeCommit = refuse
        }, 300)
      },
    }[fault]
    const leave = watch(ben.d.leaveProject(p.id))
    expect(await waitFor(() => leave.v !== 'pending', 60_000)).toBe(true)
    // In Node a dropped call ends as `unavailable` or as `cancelled`, by chance (seen in CI). Either says it was not answered.
    expect(leave.v.replace(/:(unavailable|cancelled)$/, ':not reached')).toBe(want)
    const members = (await serverProject(p.id))!.members as Record<string, string>
    expect(benUid in members).toBe(stillMember)
  }, 90_000)
})

it('two tabs of one person: each tab keeps its own work [control of R2]', async () => {
  const { uid, p } = await alone(wire, [day('01')])
  const [first, second] = [via(wire, uid), via(wire, uid)]
  const [one, other] = [await Tab.open(driverOn(uid, first), p.id), await Tab.open(driverOn(uid, second), p.id)]
  one.adds('02', 2)
  other.adds('03', 3)
  expect(await one.settled()).toBe(true)
  expect(await other.settled()).toBe(true)
  expect(await onServer(p.id)).toBe('01=1 02=2 03=3')
})
