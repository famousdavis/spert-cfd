// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Two people each delete one of a project's last two states [N3]: the merged
 * document has none. The page must still open, and a state can be added to it.
 */
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { LS_ACTIVE_PROJECT } from '@/lib/constants'
import { ProjectListProvider } from '@/contexts/project-list-context'
import { ActiveProjectProvider } from '@/contexts/active-project-context'
import { ProjectDashboard } from '@/components/project-dashboard'
import { client, newProject, seedMembers, serverProject, sleep, uniqueId } from '../helpers'
import { driverOn, withLinks } from './tabs'

const storage = vi.hoisted(() => ({ driver: null as unknown }))
vi.mock('@/contexts/storage-context', () => ({ useStorage: () => ({ driver: storage.driver }) }))
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

withLinks()
afterEach(cleanup)

it('the project opens, and a state can be added', async () => {
  const [anaUid, benUid] = [uniqueId('ana'), uniqueId('ben')]
  const [ana, ben] = [driverOn(anaUid, client(anaUid)), driverOn(benUid, client(benUid))]
  const made = newProject(uniqueId('p'), 'N3')
  const [first, second] = made.workflow
  const p = { ...made, workflow: [first, second], snapshots: [{ date: '2026-12-01', counts: { [first.id]: 3, [second.id]: 3 } }] }
  await ana.createProject(p)
  await seedMembers(p.id, { [benUid]: 'editor' })
  await Promise.all([ana.saveProject({ ...p, workflow: [second] }, p), ben.saveProject({ ...p, workflow: [first] }, p)])
  expect(await serverProject(p.id)).toMatchObject({ workflow: [], snapshots: [{ date: '2026-12-01' }] })

  localStorage.setItem(LS_ACTIVE_PROJECT, p.id)
  storage.driver = driverOn(anaUid, client(anaUid))
  render(<ProjectListProvider><ActiveProjectProvider><ProjectDashboard /></ActiveProjectProvider></ProjectListProvider>)
  fireEvent.click(await screen.findByRole('button', { name: /edit/i }, { timeout: 10_000 }))
  fireEvent.click(await screen.findByRole('button', { name: /add state/i }))
  await act(() => sleep(1000))
  const now = await serverProject(p.id)
  expect(now!.workflow).toHaveLength(1)
  expect(now!.snapshots).toHaveLength(1)
})
