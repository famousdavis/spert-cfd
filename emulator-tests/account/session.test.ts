// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Signing out and moving on the real SDK, the real driver and the deployed
 * rules. Only auth is a stand-in (`fake-suite`): nobody signs in to anything.
 * Names in brackets are the design's.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { doc, getDocFromServer, initializeFirestore, runTransaction, setDoc, terminate, type Firestore } from 'firebase/firestore'
import { loadPage as load, accept, aProject, putInBrowser, type PageLoad } from '@/lib/account/__tests__/page-load'
import { newWorld, person, world } from '@/lib/account/__tests__/fake-suite'
import { REASON_FAILED, REASON_UNREACHABLE } from '@/lib/spert-account'
import { serverProject, serverSettings, sleep, uniqueId, waitFor } from '../helpers'
import { alone, day, disconnected, held, holdKeys, onServer, slow, via, watch, wire, withLinks } from './tabs'

const net = vi.hoisted(() => ({
  next: '',
  page: null as unknown,
  /** Runs once, as the next project is written whole. */
  atCreate: null as ((data: object) => object) | null,
}))
// A session that ends opens an instance for the next person: here it says who that is.
vi.mock('firebase/firestore', async (original) => {
  const sdk = await original<typeof import('firebase/firestore')>()
  return {
    ...sdk,
    initializeFirestore: (app: never, settings: never) => {
      const db = sdk.initializeFirestore(app, settings)
      if (net.next) sdk.connectFirestoreEmulator(db, '127.0.0.1', wire.port, { mockUserToken: { user_id: net.next } })
      return db
    },
    setDoc: (ref: { path: string }, data: object, ...rest: unknown[]) => {
      const act = ref.path.startsWith('spertcfd_projects/') ? net.atCreate : null
      if (act) net.atCreate = null
      return (sdk.setDoc as (...a: unknown[]) => Promise<void>)(ref, act ? act(data) : data, ...rest)
    },
  }
})
vi.mock('firebase/auth', async () => (await import('@/lib/account/__tests__/fake-suite')).authModule)
vi.mock('@/lib/firebase', async () => {
  const lib = (await import('@/lib/account/__tests__/fake-suite')).firebaseLib()
  return { ...lib, get auth() { return lib.auth }, get db() { return net.page } }
})

withLinks()
let uid = ''
beforeEach(() => {
  newWorld()
  net.next = ''
  net.atCreate = null
  uid = uniqueId('u')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

/** A load of the page with `who` signed in. */
async function signedIn(who = uid, { beside = false } = {}): Promise<PageLoad> {
  accept()
  localStorage.setItem('spertcfd-acct:hint', '1')
  world().currentUser = person(who)
  net.page = via(wire, who)
  net.next = who
  const page = await load({ beside })
  await until(() => page.getSession().gateOpen && page.getSession().status === 'signedIn')
  return page
}
async function until(pred: () => boolean, ms = 12_000) {
  await waitFor(pred, ms)
  expect(pred()).toBe(true)
}
/** The projects of `who` in the account, by an instance of their own. */
async function inAccount(who = uid): Promise<Array<{ id: string; name: string }>> {
  const { driverOn } = await import('./tabs')
  return driverOn(who, via(wire, who)).loadProjectList()
}
async function move(page: PageLoad, ...ids: string[]) {
  await until(() => ids.every((id) => page.getSession().candidates.some((c) => c.id === id)))
  page.reviewCandidates()
  await page.moveTicked(ids)
  return page.getSession().offer.result!
}
const inBrowser = (id = 'b1') => localStorage.getItem(`cfd-lab-project-${id}`)
const uploads = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.includes(':upload:'))

describe('a move, under the deployed rules [T4]', () => {
  beforeEach(() => {
    putInBrowser(aProject('b1', 'Mine', { snapshots: [day('01', 7)], _changeLog: [{ action: 'created', timestamp: '2026-01-01T00:00:00.000Z', actor: 'someone' }] }))
    localStorage.setItem('spertcfd-project-prefs', '{"b1":{"color":"teal","archived":true}}')
  })

  it('the account takes the project, its log, its colour and its place; the copy goes at Close', async () => {
    const page = await signedIn()
    const { moved, failed } = await move(page, 'b1')
    expect(failed).toEqual([])
    const { accountId } = moved[0].record
    const stored = (await serverProject(accountId))!
    expect(stored).toMatchObject({ name: 'Mine', owner: uid, members: { [uid]: 'owner' }, snapshots: [day('01', 7)] })
    expect((stored._changeLog as Array<{ action: string }>).map((e) => e.action)).toEqual(['created', 'uploaded', 'created'])
    expect(await serverSettings(uid)).toEqual({ projectOrder: [accountId], projectPrefs: { [accountId]: { color: 'teal', archived: true } } })
    await page.closeResult(false)
    expect([inBrowser(), uploads()]).toEqual([null, []])
  })

  it.each([
    ['lands, and its answer is lost', (data: object) => { wire.loseAnswerTo('uploaded'); return data }, 1],
    ['never leaves', (data: object) => { wire.down(); return data }, 0],
  ])('the create %s, and the page goes: the next sign-in leaves one project, and no copy here', async (_case, act, there) => {
    const page = await signedIn()
    net.atCreate = act
    void move(page, 'b1')
    await until(() => wire.isDown)
    await sleep(500)
    const [record] = uploads().map((k) => JSON.parse(localStorage.getItem(k)!))
    expect(record.state).toBe('pending')
    expect(await serverProject(record.accountId) ? 1 : 0).toBe(there)
    // `closePage` ends only the stand-ins. Its real connection must go too, or the old page sends its create when the
    // link is back, and can write its record again after the next sign-in has removed it.
    await disconnected(net.page as Firestore)
    wire.up()
    world().closePage()
    await signedIn()
    await until(() => uploads().length === 0)
    expect(await inAccount()).toMatchObject([{ id: record.accountId, name: 'Mine' }])
    expect(inBrowser()).toBeNull()
  })

  it('no connection: "not reached", and nothing is left half way', async () => {
    const page = await signedIn()
    await until(() => page.getSession().candidates.length === 1)
    wire.down()
    expect((await move(page, 'b1')).failed).toEqual([{ name: 'Mine', reason: REASON_UNREACHABLE }])
    expect(uploads()).toEqual([])
    expect(inBrowser()).not.toBeNull()
  })

  it('refused by the rules: not in the account, and offered again [Y7]', async () => {
    const page = await signedIn()
    net.atCreate = (data) => ({ ...data, notInTheRules: 1 })
    const before = inBrowser()
    expect(await move(page, 'b1')).toMatchObject({ moved: [], failed: [{ name: 'Mine', reason: REASON_FAILED }] })
    expect([inBrowser(), uploads()]).toEqual([before, []])
    expect(page.getSession().candidates.map((c) => c.id)).toEqual(['b1'])
    expect(await inAccount()).toEqual([])
  })

  it('ticked in two tabs at once: one project', async () => {
    const one = await signedIn()
    const two = await signedIn(uid, { beside: true })
    await Promise.all([move(one, 'b1'), move(two, 'b1')])
    expect(await inAccount()).toHaveLength(1)
  })

  it('edited while it moved: the edit stays here', async () => {
    const page = await signedIn()
    await move(page, 'b1')
    putInBrowser(aProject('b1', 'Mine', { snapshots: [day('01', 8)] }))
    await page.closeResult(false)
    expect(inBrowser()).toContain('"backlog":8')
    expect(uploads()).toEqual([])
  })
})

describe('a sign-out by choice that cannot send [T14]', () => {
  const HOLDS = () => held(uid).map(({ name, days }) => ({ name, days }))
  async function stuck(): Promise<{ page: PageLoad; id: string }> {
    const page = await signedIn()
    const p = aProject(uniqueId('p'), 'Work', { snapshots: [day('01', 1)] })
    await page.writeTarget().createProject(p)
    await page.read()
    wire.down()
    return { page, id: p.id }
  }
  const edit = async (page: PageLoad, id: string, count: number) => {
    const from = aProject(id, 'Work', { snapshots: [day('01', 1)] })
    return watch(page.writeTarget().saveProject({ ...from, snapshots: [day('01', count)] }, from))
  }

  it('"Keep them": the whole project is held; this account is offered it, writes nothing by itself, and gets a new project', async () => {
    const { page, id } = await stuck()
    await edit(page, id, 9)
    await page.signOutByChoice()
    expect(page.getSession().question).toEqual({ canKeep: true, lost: false })
    expect(holdKeys(uid)).toEqual([])
    await page.answerQuestion('keep')
    expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: null })
    expect(HOLDS()).toEqual([{ name: 'Work', days: '01=9' }])
    wire.up()

    const again = await signedIn()
    await until(() => again.getSession().candidates.length === 1)
    await sleep(1_000)
    expect(await onServer(id)).toBe('01=1')
    const { moved } = await move(again, again.getSession().candidates[0].id)
    await again.closeResult(false)
    expect(await onServer(id)).toBe('01=1')
    expect(await onServer(moved[0].record.accountId)).toBe('01=9')
    expect(holdKeys(uid)).toEqual([])
  })

  it('"Stay signed in", then an edit: both reach the account [Z6]', async () => {
    const { page, id } = await stuck()
    await edit(page, id, 9)
    await page.signOutByChoice()
    await page.answerQuestion('stay')
    await edit(page, id, 11)
    wire.up()
    await until(() => !page.getSession().driver.isUnsent!(), 30_000)
    expect(await onServer(id)).toBe('01=11')
    expect(holdKeys(uid)).toEqual([])
  }, 60_000)

  it('"Sign out anyway": nothing is held; and the same person signing in again in this page sends nothing of it', async () => {
    const { page, id } = await stuck()
    await edit(page, id, 9)
    page.writeTarget().setProjectPref(id, 'color', 'teal') // the SDK itself keeps this one, and would send it
    await page.signOutByChoice()
    await page.answerQuestion('anyway')
    expect(holdKeys(uid)).toEqual([])
    wire.up()
    accept()
    world().popup = () => person(uid)
    await page.signIn('google')
    await until(() => page.getSession().status === 'signedIn' && page.getSession().gateOpen)
    await sleep(12_000) // longer than the SDK waits before it tries its connection again
    expect(page.names()).toEqual(['Work'])
    expect(await onServer(id)).toBe('01=1')
    expect(await serverSettings(uid)).not.toHaveProperty('projectPrefs')
  })

  it('another person instead [9.4]: the first one’s work is held for them alone, and the second’s account shows', async () => {
    const { page, id } = await stuck()
    await edit(page, id, 9)
    const next = uniqueId('u')
    net.next = next
    wire.up()
    wire.down()
    world().report(person(next))
    await until(() => page.getSession().user?.uid === next)
    expect(HOLDS()).toEqual([{ name: 'Work', days: '01=9' }])
    wire.up()
    await until(() => page.getSession().gateOpen, 30_000)
    expect(page.names()).toEqual([])
    expect(page.getSession().candidates).toEqual([])
    expect(await onServer(id)).toBe('01=1')
  }, 60_000)

  describe('what cannot be held [Y2, Z9]', () => {
    it('a colour alone: the lost line in the question, nothing to keep, and nothing said afterwards', async () => {
      const { page, id } = await stuck()
      page.writeTarget().setProjectPref(id, 'color', 'teal')
      await page.signOutByChoice()
      expect(page.getSession().question).toEqual({ canKeep: false, lost: true })
      await page.answerQuestion('anyway')
      expect(page.getSession()).toMatchObject({ status: 'signedOut', notice: null })
    })

    it('beside a project that can: both offered, the hold written, and nothing said afterwards', async () => {
      const { page, id } = await stuck()
      page.writeTarget().setProjectPref(id, 'color', 'teal')
      await edit(page, id, 9)
      await page.signOutByChoice()
      expect(page.getSession().question).toEqual({ canKeep: true, lost: true })
      await page.answerQuestion('keep')
      expect(HOLDS()).toEqual([{ name: 'Work', days: '01=9' }])
      expect(page.getSession().notice).toBeNull()
    })

    it('this browser refuses the hold: said afterwards', async () => {
      const { page, id } = await stuck()
      await edit(page, id, 9)
      await page.signOutByChoice()
      const real = Storage.prototype.setItem
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
        if (k.includes(':unsent:')) throw new DOMException('full', 'QuotaExceededError')
        real.call(this, k, v)
      })
      await page.answerQuestion('keep')
      spy.mockRestore()
      expect(page.getSession().notice).toEqual({ kind: 'choice', kept: false, lost: true })
    })
  })
})

describe('what the stand-in for the SDK says of `terminate()`, on the SDK', () => {
  it.each([
    ['a transaction', 'pending', 'resolved', (db: Firestore, who: string) =>
      runTransaction(db, async (tx) => { tx.set(doc(db, 'spertcfd_settings', who), { projectOrder: ['x'] }) })],
    ['a write', 'resolved', 'pending', (db: Firestore, who: string) => setDoc(doc(db, 'spertcfd_settings', who), { projectOrder: ['x'] })],
  ])('with the commit of %s out: %s; its own answer in the end: %s; and a later call is refused', async (_what, ends, answered, commit) => {
    const { uid: who, db } = await alone(slow, [day('01')])
    slow.delay = 3_000
    const written = watch(commit(db, who))
    await sleep(500)
    const ended = watch(terminate(db))
    await sleep(2_000)
    expect([written.v, ended.v]).toEqual(['pending', ends])
    expect(() => setDoc(doc(db, 'spertcfd_settings', who), {})).toThrow(expect.objectContaining({ code: 'failed-precondition' }))
    slow.delay = 0
    await sleep(6_000)
    expect(written.v).toBe(answered)
  })

  it('a read out is refused, `aborted`', async () => {
    const { uid: who, db } = await alone(slow, [day('01')])
    slow.delay = 3_000
    const read = watch(getDocFromServer(doc(db, 'spertcfd_settings', who)))
    await sleep(300)
    void terminate(db)
    await sleep(1_000)
    expect(read.v).toBe('rejected:aborted')
  })

  it('[control] with nothing out it settles', async () => {
    const { db } = await alone(wire, [day('01')])
    const ended = watch(terminate(db))
    await sleep(3_000)
    expect(ended.v).toBe('resolved')
  })

  it('an instance opened on the ended one’s app works at once', async () => {
    const { uid: who, db } = await alone(wire, [day('01')])
    net.next = who
    void terminate(db)
    const next = initializeFirestore(db.app, {})
    expect(await Promise.race([setDoc(doc(next, 'spertcfd_settings', who), { projectOrder: ['x'] }).then(() => 'written'), sleep(5_000)])).toBe('written')
    await terminate(next)
  })
})
