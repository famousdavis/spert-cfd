// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * A save that landed and whose answer never came, and one that never left. Each
 * control is the same path without the fault, or with the write dropped before
 * it left. Names in brackets are the cases of the v0.27.0 design.
 */
import { describe, expect, it, vi } from 'vitest'
import { sleep, waitFor } from '../helpers'
import { faults, gateBeforeCommit } from './faults'
import { alone, day, nameOnServer, onServer, two, withLinks, wire } from './tabs'

vi.mock('firebase/firestore', async (original) => (await import('./faults')).withFaults(await original()))

withLinks()

describe('Ben saves, his answer is lost, and Ana changes another day', () => {
  const days = [day('01', 5), day('02', 1), day('03', 3)]
  it.each([
    ['Ana sets day 02 [AD1]', 'lost', 'sets', '01=75 02=9 03=3'],
    ['Ana deletes day 03 [AD1del]', 'lost', 'deletes', '01=75 02=1'],
    ['Ana does nothing [control]', 'lost', 'nothing', '01=75 02=1 03=3'],
    ['the save never left [AMBc]', 'cut', 'sets', '01=75 02=9 03=3'],
  ] as const)('%s: every change is there, and nobody is told of a loss', async (_case, fault, anaDoes, want) => {
    const { p, ana, ben, benDb } = await two(wire, days)
    faults.db = benDb
    faults.beforeCommit = () => (fault === 'lost' ? wire.loseAnswer() : wire.down())
    ben.sets('01', 70)
    await sleep(20)
    if (anaDoes === 'sets') ana.sets('02', 9)
    if (anaDoes === 'deletes') ana.deletes('03')
    await ana.d.flush()
    await sleep(1500)
    expect((await onServer(p.id)).startsWith(fault === 'lost' ? '01=70' : '01=5')).toBe(true)
    ben.sets('01', 75)
    await sleep(3000)
    wire.up()
    expect(await ben.settled()).toBe(true)
    expect(await onServer(p.id)).toBe(want)
    expect(ben.cells).toBe(want)
    expect(ben.named).toEqual([])
  })
})

describe('one person, whose save has landed unanswered, goes on', () => {
  it.each([
    ['a third value [R3]', 'lost', 'set 75', '01=75'],
    ['the old value again [R3back]', 'lost', 'set 5', '01=5'],
    ['the day just added is deleted [R3del]', 'lost', 'add and delete', '01=5'],
    ['a third value, the save never having left [control]', 'cut', 'set 75', '01=75'],
  ] as const)('%s: the account and the screen have it', async (_case, fault, then, want) => {
    const { p, tab } = await alone(wire, [day('01', 5)])
    faults.beforeCommit = () => (fault === 'lost' ? wire.loseAnswer() : wire.down())
    if (then === 'add and delete') tab.adds('09', 9)
    else tab.sets('01', 70)
    await sleep(1200)
    expect((await onServer(p.id)) === '01=5').toBe(fault === 'cut')
    if (then === 'add and delete') tab.deletes('09')
    else tab.sets('01', then === 'set 5' ? 5 : 75)
    await sleep(2000)
    wire.up()
    expect(await tab.settled()).toBe(true)
    expect(await onServer(p.id)).toBe(want)
    expect(tab.cells).toBe(want)
    expect(tab.named).toEqual([])
  })

  it.each([
    ['a rename while the save is on the wire [R1g]', true, false, 'Renamed', '01=5'],
    ['the same, and a day added behind it [R1gN]', true, true, 'Renamed', '01=5 02=2'],
    ['no rename [control]', false, false, 'Before', '01=5'],
  ])('%s', async (_case, renames, adds, name, want) => {
    const { p, tab } = await alone(wire, [day('01', 1)])
    const gate = gateBeforeCommit()
    tab.sets('01', 5)
    expect(await waitFor(() => gate.reached)).toBe(true)
    if (renames) tab.renames('Renamed')
    wire.down()
    gate.open()
    await sleep(2000)
    if (adds) tab.adds('02', 2)
    await sleep(500)
    wire.up()
    expect(await tab.settled()).toBe(true)
    expect(await nameOnServer(p.id)).toBe(name)
    expect(await onServer(p.id)).toBe(want)
    expect(tab.named).toEqual([])
  })
})

describe('Ben\'s 70 landed, and Ana, who saw it, changed it: hers stays, and Ben is told', () => {
  it.each([
    ['she sets 9 [W3val]', 'sets', '01=9 02=1', 1],
    ['she deletes the day [W3day]', 'deletes', '02=1', 1],
    ['she does nothing [control]', 'nothing', '01=70 02=1', 0],
  ] as const)('%s', async (_case, anaDoes, want, told) => {
    const { p, ana, ben, benDb } = await two(wire, [day('01', 5), day('02', 1)])
    faults.db = benDb
    faults.beforeCommit = () => wire.loseAnswer()
    ben.sets('01', 70)
    expect(await waitFor(() => ana.cells === '01=70 02=1')).toBe(true)
    await sleep(500)
    if (anaDoes === 'sets') ana.sets('01', 9)
    if (anaDoes === 'deletes') ana.deletes('01')
    await ana.settled()
    wire.up()
    expect(await ben.settled()).toBe(true)
    expect(await onServer(p.id)).toBe(want)
    expect(ben.cells).toBe(want)
    expect(ben.named).toHaveLength(told)
  })
})

it('an attempt goes unanswered, the next meets contention: the one after it is still late, and Ana\'s newer value stays [LC]', async () => {
  const { p, ana, ben } = await two(wire, [day('01', 1)])
  wire.down()
  ben.sets('01', 5)
  await sleep(1000)
  ana.sets('01', 9)
  await ana.settled()
  faults.fail = 1
  wire.up()
  expect(await ben.settled()).toBe(true)
  expect(faults.fail).toBe(0)
  expect(await onServer(p.id)).toBe('01=9')
  expect(ben.named).toHaveLength(1)
})
