// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * TCP links to the emulator that a test can cut or slow down. In v0.27.0 these
 * are the instrument for "offline": `disableNetwork` does not stop a
 * transaction, so it cannot show what a save does without a connection.
 */
import net from 'node:net'

const EMULATOR = Number(process.env.FIRESTORE_EMULATOR_HOST!.split(':')[1])

abstract class Link {
  /** The emulator takes four ports from its own; the links stand on the next. */
  readonly port: number
  protected readonly live = new Set<net.Socket>()
  private readonly server = net.createServer((client) => this.accept(client))
  constructor(offset: number) { this.port = EMULATOR + offset }

  open = () => new Promise<void>((resolve, reject) => {
    this.server.once('error', reject)
    this.server.listen(this.port, '127.0.0.1', resolve)
  })
  close(): Promise<void> {
    this.drop()
    return new Promise((resolve) => { this.server.close(() => resolve()) })
  }
  protected drop() {
    for (const socket of this.live) socket.destroy()
    this.live.clear()
  }
  protected connect(client: net.Socket, ended: (end: () => void) => void): net.Socket {
    const server = net.connect(EMULATOR, '127.0.0.1')
    const end = () => {
      for (const socket of [client, server]) {
        this.live.delete(socket)
        socket.destroy()
      }
    }
    for (const socket of [client, server]) {
      this.live.add(socket)
      socket.on('error', end)
      socket.on('close', () => ended(end))
    }
    return server
  }
  protected abstract accept(client: net.Socket): void
}

/** Cut and restored at once, as a cable is. */
export class CutLink extends Link {
  private isUp = true
  private deaf = false
  private losing = ''
  private cutting: ReturnType<typeof setTimeout> | undefined
  constructor() { super(4) }
  get isDown() { return !this.isUp }

  /** Every connection is dropped, and new ones are refused. */
  down() {
    this.isUp = false
    this.drop()
  }
  up() {
    clearTimeout(this.cutting) // a cut still to come would undo this one
    this.isUp = true
    this.deaf = false
    this.losing = ''
  }
  /** What was sent arrives, its answer does not, and then the link is down. */
  loseAnswer() {
    this.deaf = true
    this.cutting = setTimeout(() => this.down(), 300)
  }
  /** The same, from the moment `text` goes to the server. */
  loseAnswerTo(text: string) { this.losing = text }
  protected accept(client: net.Socket) {
    if (!this.isUp) {
      client.destroy()
      return
    }
    const server = this.connect(client, (end) => end())
    client.on('data', (data) => {
      if (this.losing && data.includes(this.losing)) {
        this.losing = ''
        this.loseAnswer()
      }
      server.write(data)
    })
    server.on('data', (data) => { if (!this.deaf) client.write(data) })
  }
}

/** Every byte arrives `delay` ms later, each way. */
export class SlowLink extends Link {
  delay = 0
  constructor() { super(5) }

  protected accept(client: net.Socket) {
    const server = this.connect(client, (end) => { setTimeout(end, this.delay) })
    for (const [from, to] of [[client, server], [server, client]]) {
      from.on('data', (data) => { setTimeout(() => { if (!to.destroyed) to.write(data) }, this.delay) })
    }
  }
}
