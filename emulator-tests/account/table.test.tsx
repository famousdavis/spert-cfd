// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * What Ben's page and the account end with, by when Ana's save falls: the real
 * providers, driver and SDK (only the choice of the driver is replaced). Her
 * page and his are connected straight, but for the one real cut.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, type RenderHookResult } from '@testing-library/react'
import type { ReactNode } from 'react'
import { doc, setDoc, type Firestore } from 'firebase/firestore'
import type { Snapshot } from '@/types'
import { LS_ACTIVE_PROJECT } from '@/lib/constants'
import { PROJECTS_COL } from '@/lib/firestore-helpers'
import { ActiveProjectProvider, useActiveProject } from '@/contexts/active-project-context'
import { ProjectListProvider, useProjectList } from '@/contexts/project-list-context'
import { client, newProject, seedMembers, serverProject, sleep, uniqueId } from '../helpers'
import { type CloudDriver, driverOn, nameOnServer, via, wire, withLinks } from './tabs'

const storage = vi.hoisted(() => ({ driver: null as unknown }))
vi.mock('@/contexts/storage-context', () => ({ useStorage: () => ({ driver: storage.driver }) }))

withLinks()
afterEach(cleanup)

const wrapper = ({ children }: { children: ReactNode }) => (
  <ProjectListProvider><ActiveProjectProvider>{children}</ActiveProjectProvider></ProjectListProvider>
)
const wait = (ms: number) => act(() => sleep(ms))
/** Until the page shows it: what React has to render comes out at the end of each `act`. */
async function until(pred: () => boolean, ms = 10_000) {
  const end = Date.now() + ms
  while (!pred() && Date.now() < end) await wait(20)
  expect(pred()).toBe(true)
}
const day = (d: string, counts: Record<string, number> = { backlog: 1 }): Snapshot => ({ date: `2026-12-${d}`, counts })
/** `01{backlog:5}`: every count of every day. */
const rows = (p: { snapshots?: unknown } | null) =>
  ((p?.snapshots ?? []) as Snapshot[])
    .map((s) => `${s.date.slice(-2)}{${Object.entries(s.counts).sort().map(([k, v]) => `${k}:${v}`).join()}}`)
    .sort().join(' ')
const days = (p: { snapshots?: unknown } | null) => ((p?.snapshots ?? []) as Snapshot[]).map((s) => s.date.slice(-2)).sort().join(' ')

type Ben = RenderHookResult<{ list: ReturnType<typeof useProjectList>; active: ReturnType<typeof useActiveProject> }, unknown>
class Pair {
  constructor(readonly id: string, readonly ana: CloudDriver, readonly anaDb: Firestore, readonly ben: Ben, readonly first: Snapshot[]) {}
  get page() { return this.ben.result.current.active }
  get list() { return this.ben.result.current.list }
  server = () => serverProject(this.id)
  /** Ana saves these days, from what the project was at the start. */
  anaSaves = async (snapshots: Snapshot[]) => {
    const from = (await this.ana.loadProject(this.id))!
    return { made: this.ana.saveProject({ ...from, snapshots }, from) }
  }
  benAdds = (d: string) => act(() => this.page.updateSnapshots([...this.page.snapshots, day(d)]))
}
async function pair(first: Snapshot[] = [day('01')], benDb = client): Promise<Pair> {
  const [anaUid, benUid] = [uniqueId('ana'), uniqueId('ben')]
  const anaDb = client(anaUid)
  const ana = driverOn(anaUid, anaDb)
  const p = { ...newProject(uniqueId('p'), 'Before'), snapshots: first }
  await ana.createProject(p)
  await seedMembers(p.id, { [benUid]: 'editor' })
  ana.onProjectChange(p.id, () => {})
  await ana.loadProject(p.id)
  storage.driver = driverOn(benUid, benDb(benUid))
  localStorage.setItem(LS_ACTIVE_PROJECT, p.id)
  const ben = renderHook(() => ({ list: useProjectList(), active: useActiveProject() }), { wrapper })
  await until(() => ben.result.current.active.snapshots.length === first.length)
  await wait(400)
  return new Pair(p.id, ana, anaDb, ben, first)
}

describe('Ana adds day 02, Ben adds day 03', () => {
  it.each([1, 2, 3, 4, 5])("hers lands inside his save's 200 ms [item 0, half 1, run %s]: the account and his page have every day, and so after his next edit", async () => {
    const t = await pair()
    await t.anaSaves([day('01'), day('02')])
    await wait(120)
    t.benAdds('03')
    await wait(1200)
    expect(days(await t.server())).toBe('01 02 03')
    expect(days(t.page.project)).toBe('01 02 03')
    t.benAdds('04')
    await wait(1000)
    expect(days(await t.server())).toBe('01 02 03 04')
  })

  it.each([0, 100, 250, 600])('his edit %s ms after hers', async (after) => {
    const t = await pair()
    await t.anaSaves([day('01'), day('02')])
    if (after) await wait(after)
    t.benAdds('03')
    await wait(1500)
    expect(days(await t.server())).toBe('01 02 03')
    expect(days(t.page.project)).toBe('01 02 03')
  })

  it('he is offline, through a real cut, and comes back', async () => {
    const t = await pair([day('01')], (uid) => via(wire, uid))
    wire.down()
    t.benAdds('03')
    await wait(1000)
    expect(days(await t.server())).toBe('01')
    await (await t.anaSaves([day('01'), day('02')])).made
    expect(days(await t.server())).toBe('01 02')
    wire.up()
    await until(() => !(storage.driver as CloudDriver).isUnsent(t.id), 25_000)
    await wait(500)
    expect(days(await t.server())).toBe('01 02 03')
    expect(days(t.page.project)).toBe('01 02 03')
  })
})

describe('Ana and Ben change one day', () => {
  it('two states of it: both', async () => {
    const t = await pair([day('01', { backlog: 1, dev: 1 })])
    await t.anaSaves([day('01', { backlog: 5, dev: 1 })])
    await wait(120)
    act(() => t.page.updateSnapshots([day('01', { ...t.page.snapshots[0].counts, dev: 7 })]))
    await wait(1500)
    expect(rows(await t.server())).toBe('01{backlog:5,dev:7}')
    expect(rows(t.page.project)).toBe('01{backlog:5,dev:7}')
  })

  it('she changes a count, he deletes the day before he hears: her count stays, and (online) nobody is told', async () => {
    const t = await pair([day('01'), day('02')])
    const told: string[][] = []
    ;(storage.driver as CloudDriver).onSaveLost((e) => told.push(e.what))
    await t.anaSaves([day('01', { backlog: 9 }), day('02')])
    await wait(120)
    act(() => t.page.updateSnapshots([day('02')]))
    await wait(1500)
    expect(rows(await t.server())).toBe('01{backlog:9} 02{backlog:1}')
    expect(rows(t.page.project)).toBe('01{backlog:9} 02{backlog:1}')
    expect(told).toEqual([])
  })
})

it('a row CFD cannot read outlives an edit of Ben\'s', async () => {
  const t = await pair()
  const odd = { date: 'not-a-date', counts: { backlog: 3 } }
  await setDoc(
    doc(t.anaDb, PROJECTS_COL, t.id),
    { snapshots: [day('01'), odd], updatedAt: new Date().toISOString(), _version: '0.26.1' },
    { mergeFields: ['snapshots', 'updatedAt', '_version'] },
  )
  await wait(500)
  t.benAdds('05')
  await wait(1200)
  expect(rows(await t.server())).toBe('01{backlog:1} 05{backlog:1} te{backlog:3}')
})

it('an edit and a rename in one instant: both', async () => {
  const t = await pair()
  t.benAdds('02')
  act(() => t.list.renameProject(t.id, 'Renamed'))
  await wait(1200)
  expect(await nameOnServer(t.id)).toBe('Renamed')
  expect(days(await t.server())).toBe('01 02')
  expect(t.page.project?.name).toBe('Renamed')
})

it("an edit made on an older render than the page's last delivery carries Ben's change alone [S11]", async () => {
  const t = await pair([day('01'), day('02')])
  const { updateSnapshots, snapshots } = t.page
  await (await t.anaSaves([day('01', { backlog: 9 }), day('02'), day('04')])).made
  await until(() => days(t.page.project).includes('04'))
  act(() => updateSnapshots(snapshots.map((s) => (s.date === '2026-12-02' ? day('02', { backlog: 5 }) : s))))
  await wait(1200)
  expect(rows(await t.server())).toBe('01{backlog:9} 02{backlog:5} 04{backlog:1}')
  expect(rows(t.page.project)).toBe('01{backlog:9} 02{backlog:5} 04{backlog:1}')
})
