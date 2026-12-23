// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/** Replace from a file: the file's whole project, over what the account has at that moment. Names in brackets are the design's. */
import { describe, expect, it, vi } from 'vitest'
import { patchProject, serverProject, sleep } from '../helpers'
import { alone, day, held, onServer, withLinks, watch, wire } from './tabs'

vi.mock('firebase/firestore', async (original) => (await import('./faults')).withFaults(await original()))

withLinks()

/** Mine is open (or closed), somebody adds day 04 and a row CFD cannot read, and a file replaces it. */
async function replaced(how: 'open' | 'closed' | 'offline') {
  const mine = await alone(wire, [day('01', 1)], 'Mine')
  const { p, d, tab } = mine
  if (how === 'closed') tab.close()
  const file = { ...p, name: 'from file', snapshots: [day('01', 4), day('10', 10)], settings: { ...p.settings, showWipWarnings: false } }
  if (how === 'offline') {
    wire.down()
    tab.sets('01', 50)
    await sleep(400)
  }
  await patchProject(p.id, { snapshots: [day('01', 1), day('04', 4), { date: 'not-a-date', counts: { backlog: 3 } }] })
  const answer = watch(d.replaceProject(file))
  await sleep(1200)
  return { ...mine, answer }
}

describe('the account ends with the file\'s days, name and settings, and keeps a row CFD cannot read', () => {
  it.each(['open', 'closed', 'offline'] as const)('the project is %s [S7]', async (how) => {
    const { p, tab, answer } = await replaced(how)
    if (how === 'offline') expect(answer.v).toBe('pending')
    wire.up()
    expect(await tab.settled()).toBe(true)
    expect(answer.v).toBe('resolved')
    const server = (await serverProject(p.id)) as unknown as typeof p
    expect(server.name).toBe('from file')
    expect(server.snapshots.map((s) => s.date).sort()).toEqual(['2026-12-01', '2026-12-10', 'not-a-date'])
    expect(server.snapshots.find((s) => s.date.endsWith('-01'))!.counts.backlog).toBe(4)
    expect(server.settings.showWipWarnings).toBe(false)
    expect(tab.named).toEqual([])
    if (how !== 'closed') expect(tab.cells).toBe('01=4 10=10')
  })
})

it('the tab closes while a Replace waits: the hold is the file\'s project, without the edit it replaced [S7held]', async () => {
  const { uid, db, p, tab } = await replaced('offline')
  await tab.shuts(db)
  expect(held(uid)).toMatchObject([{ name: 'from file', days: '01=4 10=10' }])
  expect(await onServer(p.id)).toBe('01=1 04=4 te=3')
})
