// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * Faults a test arms in the SDK's transactions, and a listener whose messages
 * come late. Everything else is the real SDK on the emulator:
 *
 *   vi.mock('firebase/firestore', async (original) => (await import('./faults')).withFaults(await original()))
 */
import { createRequire } from 'node:module'
import { realpathSync } from 'node:fs'
import type { Firestore, Transaction, TransactionOptions } from 'firebase/firestore'

type Sdk = typeof import('firebase/firestore')

const none = {
  /** Run once, when the next transaction (of `db`, if set) has made its writes and has not sent them. */
  beforeCommit: null as (() => void | Promise<void>) | null,
  db: null as Firestore | null,
  /** So many transactions are answered with this code, and are not run. */
  fail: 0,
  code: 'aborted',
}
export const faults = { ...none, started: 0 }

/** A gate a transaction stands at until the test opens it. */
export function gateBeforeCommit() {
  let open!: () => void
  const opened = new Promise<void>((resolve) => { open = resolve })
  const gate = { reached: false, open }
  faults.beforeCommit = () => {
    gate.reached = true
    return opened
  }
  return gate
}
/** The same, and then the transaction is refused with `code`, never sent. */
export function refuseAtGate(code: string) {
  const gate = gateBeforeCommit()
  const stand = faults.beforeCommit!
  faults.beforeCommit = async () => {
    await stand()
    throw Object.assign(new Error('injected'), { code })
  }
  return gate
}

export function clearFaults() {
  Object.assign(faults, none, { started: 0 })
  listenerLag.ms = 0
}

export function withFaults(sdk: Sdk): Sdk {
  const runTransaction: Sdk['runTransaction'] = (db, update, options?: TransactionOptions) => {
    faults.started++
    if (faults.fail > 0) {
      faults.fail--
      return Promise.reject(Object.assign(new Error('injected'), { code: faults.code }))
    }
    return sdk.runTransaction(db, async (tx: Transaction) => {
      const result = await update(tx)
      const act = faults.beforeCommit
      if (act && (!faults.db || faults.db === db)) {
        faults.beforeCommit = null
        await act()
      }
      return result
    }, options)
  }
  return { ...sdk, runTransaction }
}

/** The listeners' messages reach the SDK this much later; a transaction's read and commit are not on that stream. */
export const listenerLag = { ms: 0 }

type Push = (message: unknown, encoding?: unknown) => boolean
const inFirestore = createRequire(realpathSync('node_modules/@firebase/firestore/package.json'))
const { ClientDuplexStreamImpl } = inFirestore('@grpc/grpc-js/build/src/call.js') as { ClientDuplexStreamImpl: { prototype: { push: Push } } }
const push = ClientDuplexStreamImpl.prototype.push
ClientDuplexStreamImpl.prototype.push = function late(message, encoding) {
  if (!listenerLag.ms || message === null) return push.call(this, message, encoding)
  setTimeout(() => push.call(this, message, encoding), listenerLag.ms)
  return true
}
