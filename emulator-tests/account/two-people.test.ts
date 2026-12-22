// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** Two people in one project, on slow links and with one of them offline. Names in brackets are the design's. */
import { describe, expect, it, vi } from 'vitest'
import { patchProject, sleep, waitFor } from '../helpers'
import { faults } from './faults'
import { alone, day, nameOnServer, onServer, slow, two, withLinks, wire } from './tabs'

vi.mock('firebase/firestore', async (original) => (await import('./faults')).withFaults(await original()))

withLinks()

describe('a day of Ana\'s arrives while Ben\'s save is out', () => {
  it('both are kept on a 300 ms link, and Ben\'s next edit keeps them [item 0, I0slow]', async () => {
    const { p, ana, ben } = await two(slow, [day('01')])
    slow.delay = 300
    ben.adds('03', 3)
    await sleep(100)
    ana.adds('02', 2)
    void ana.d.flush()
    expect(await ana.settled()).toBe(true)
    expect(await ben.settled()).toBe(true)
    await sleep(700)
    expect(await onServer(p.id)).toBe('01=1 02=2 03=3')
    expect(ben.cells).toBe('01=1 02=2 03=3')
    ben.adds('04', 4)
    expect(await ben.settled()).toBe(true)
    expect(await onServer(p.id)).toBe('01=1 02=2 03=3 04=4')
  })
})

describe('Ana types without a stop', () => {
  it.each([
    ['every 400 ms, on a 200 ms link [CT2a]', 200, 400],
    ['every 700 ms, on a 150 ms link [CT2b]', 150, 700],
    ['every 5 s [control]', 200, 5000],
  ])('%s: Ben\'s one edit is saved, and he is never told it failed', async (_case, delay, gap) => {
    const { p, ana, ben } = await two(slow, [day('01', 1), day('05', 0)])
    slow.delay = delay
    let typing = true
    let typed = 0
    const typist = (async () => {
      while (typing) {
        ana.sets('05', ++typed)
        await sleep(gap)
      }
    })()
    await sleep(800)
    const save = ben.sets('01', 70)
    await sleep(6000)
    typing = false
    await typist
    expect(await ana.settled()).toBe(true)
    expect(await ben.settled()).toBe(true)
    await sleep(500)
    expect(save.v).toBe('resolved')
    expect(ben.named).toEqual([])
    expect(await onServer(p.id)).toBe(`01=70 05=${typed}`)
    expect(ben.cells).toBe(`01=70 05=${typed}`)
  })
})

describe('Ben changes something offline, and Ana changes something meanwhile', () => {
  it.each([
    ['the same count: hers, and he is told [ctl]', 'sets 01', 'sets 01', '01=9 02=1', ['both-changed:day 2026-12-01 backlog']],
    ['she deletes the day he changed [delR]', 'sets 01', 'deletes 01', '02=1', ['both-changed:day 2026-12-01']],
    ['he deletes the day she changed [delB]', 'deletes 01', 'sets 01', '01=9 02=1', ['both-changed:day 2026-12-01 (deleted here)']],
    ['different days: both [keepAll]', 'sets 01', 'sets 02', '01=5 02=9', []],
  ] as const)('%s', async (_case, benDoes, anaDoes, want, told) => {
    const { p, ana, ben } = await two(wire, [day('01', 1), day('02', 1)])
    wire.down()
    if (benDoes === 'deletes 01') ben.deletes('01')
    else ben.sets('01', 5)
    await sleep(2000)
    if (anaDoes === 'deletes 01') ana.deletes('01')
    else ana.sets(anaDoes === 'sets 02' ? '02' : '01', 9)
    expect(await ana.settled()).toBe(true)
    wire.up()
    expect(await ben.settled()).toBe(true)
    expect(await onServer(p.id)).toBe(want)
    expect(ben.cells).toBe(want)
    expect(ben.named).toEqual(told)
  })
})

describe('the later of two online edits to one count stands, and nobody is told', () => {
  it.each([[1, 100], [2, 100], [3, 100], ['control', 1500]])('Ben\'s, inside Ana\'s save, both on slow links [R4 %s]', async (_run, gap) => {
    const { p, ana, ben } = await two(slow, [day('01', 5)], slow)
    slow.delay = 150
    ana.sets('01', 9)
    await sleep(gap as number)
    ben.sets('01', 8)
    expect(await ana.settled()).toBe(true)
    expect(await ben.settled()).toBe(true)
    expect(await onServer(p.id)).toBe('01=8')
    expect([...ana.named, ...ben.named]).toEqual([])
  })

  it.each([
    ['Ben\'s reaches the account last, 100 ms behind on the clock [rvlater]', 100, '01=5'],
    ['Ana\'s, 2.5 s later [control]', 2500, '01=9'],
  ])('%s', async (_case, gap, want) => {
    const { p, ana, ben } = await two(slow, [day('01', 1)])
    slow.delay = 400
    ben.sets('01', 5)
    await sleep(gap)
    ana.sets('01', 9)
    expect(await ana.settled()).toBe(true)
    expect(await ben.settled()).toBe(true)
    expect(await onServer(p.id)).toBe(want)
    expect([...ana.named, ...ben.named]).toEqual([])
  })

  it.each([1, 2, 3])('Ana corrects a count of Ben\'s while he goes on adding days: her correction stays [P2 %s]', async () => {
    const { p, ana, ben } = await two(slow, [day('01', 5)])
    slow.delay = 150
    ben.sets('01', 70)
    const correction = (async () => {
      await waitFor(() => ana.cells.startsWith('01=70'))
      await sleep(1000)
      ana.sets('01', 7)
    })()
    for (let i = 2; i <= 12; i++) {
      await sleep(300)
      ben.adds(String(i).padStart(2, '0'), i)
    }
    await correction
    expect(await ana.settled()).toBe(true)
    expect(await ben.settled()).toBe(true)
    const server = await onServer(p.id)
    expect(server.startsWith('01=7 ')).toBe(true)
    expect(server.split(' ')).toHaveLength(12)
    expect(ben.named).toEqual([])
  })
})

describe('a rename and an edit on a 300 ms link', () => {
  it.each([[true, 'Renamed'], [false, 'Before']])('somebody\'s newer count of another day is kept (rename: %s) [RNc]', async (renames, name) => {
    const { p, tab } = await alone(slow, [day('01', 5), day('02', 1)])
    slow.delay = 300
    if (renames) tab.renames('Renamed')
    await sleep(20)
    await patchProject(p.id, { snapshots: [day('01', 5), day('02', 3)] })
    await sleep(100)
    tab.sets('01', 6)
    expect(await tab.settled()).toBe(true)
    await sleep(1000)
    expect(await onServer(p.id)).toBe('01=6 02=3')
    expect(await nameOnServer(p.id)).toBe(name)
    expect(tab.cells).toBe('01=6 02=3')
    expect(tab.named).toEqual([])
  })

  it.each([['while B is out', false], ['after B was saved [control]', true]])('A to B and back to A, %s: it is A [O1]', async (_case, waits) => {
    const { p, tab } = await alone(slow, [day('01', 5)], 'A')
    slow.delay = 300
    const first = tab.renames('B')
    await sleep(700)
    if (waits) await tab.settled()
    const second = tab.renames('A')
    expect(await tab.settled()).toBe(true)
    await sleep(700)
    expect(await nameOnServer(p.id)).toBe('A')
    expect(tab.shown.name).toBe('A')
    expect([first.v, second.v, ...tab.named]).toEqual(['resolved', 'resolved'])
  })
})

describe('Ana\'s version, saved an instant before Ben\'s, reaches his listener after his save was answered', () => {
  /** Ben listens anew, so that the first delivery is behind him, and then every message comes late. */
  async function lateListener() {
    const { listenerLag } = await import('./faults')
    const both = await two(wire, [day('01', 1), day('02', 1)])
    both.ben.close()
    both.ben.listen()
    await sleep(400)
    listenerLag.ms = 700
    return { ...both, listenerLag }
  }

  it('his screen never goes back to it [BACK]', async () => {
    const { p, ben, listenerLag } = await lateListener()
    listenerLag.ms = 1200
    ben.screens.length = 0
    await patchProject(p.id, { snapshots: [day('01', 1), day('02', 9)] })
    ben.sets('01', 70)
    await sleep(4500)
    listenerLag.ms = 0
    expect(ben.screens.filter((s) => s.startsWith('01=1 '))).toEqual([])
    expect(ben.cells).toBe('01=70 02=9')
  })

  it.each([['late [BACKloss]', 1200], ['on time [control]', 0]])('he types again as the network drops, the listener %s: his new value is kept', async (_case, lag) => {
    const { p, ben, listenerLag } = await lateListener()
    listenerLag.ms = lag
    await patchProject(p.id, { snapshots: [day('01', 1), day('02', 9)] })
    ben.sets('01', 70)
    await sleep(1600)
    wire.down()
    ben.sets('01', 75)
    listenerLag.ms = 0
    await sleep(2000)
    expect(await onServer(p.id)).toBe('01=70 02=9')
    wire.up()
    expect(await ben.settled()).toBe(true)
    expect(await onServer(p.id)).toBe('01=75 02=9')
    expect(ben.cells).toBe('01=75 02=9')
    expect(ben.named).toEqual([])
  })

  it.each([['a check of the account goes unanswered [OFFR]', true], ['nothing to check [control]', false]])('%s; offline he types 5 where Ana typed 9: hers stays, and he is told', async (_case, checks) => {
    const { p, ana, ben, benDb, listenerLag } = await lateListener()
    if (checks) await patchProject(p.id, { snapshots: [day('01', 1), day('02', 9)] })
    else listenerLag.ms = 0
    const rename = ben.renames('N')
    expect(await waitFor(() => rename.v !== 'pending')).toBe(true)
    if (checks) {
      faults.db = benDb
      faults.beforeCommit = () => wire.down()
      expect(await waitFor(() => faults.beforeCommit === null)).toBe(true)
    } else {
      await sleep(500)
      wire.down()
    }
    listenerLag.ms = 0
    await sleep(150)
    ana.sets('01', 9)
    expect(await ana.settled()).toBe(true)
    ben.sets('01', 5)
    await sleep(500)
    expect(ben.d.isUnsent(p.id)).toBe(true)
    expect((await onServer(p.id)).startsWith('01=9')).toBe(true)
    wire.up()
    expect(await ben.settled()).toBe(true)
    expect((await onServer(p.id)).startsWith('01=9')).toBe(true)
    expect(ben.named).toHaveLength(1)
  })
})
