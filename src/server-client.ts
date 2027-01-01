import type { ChildProcess } from 'node:child_process'
import { LanguageClient, type MessageTransports } from 'vscode-languageclient/node.js'

/** How long a server that was asked to stop gets to exit by itself. */
const EXIT_LIMIT_MS = 500

/** A client whose server process can be ended for certain, whatever state the client is in. */
export class ServerClient extends LanguageClient {
  private launch: Promise<ChildProcess | undefined> | undefined
  /** Set before the server is asked to stop. Keeps the client from starting another one. */
  ended = false

  protected override createMessageTransports(encoding: string): Promise<MessageTransports> {
    if (this.ended) return Promise.reject(new Error('The language server was stopped.'))
    const transports = super.createMessageTransports(encoding)
    // Kept here because the client forgets the process once a stop times out; it has no public access to it.
    this.launch = transports.then(() => this['_serverProcess'], () => undefined)
    return transports
  }

  /** An ended server closes its connection, which the client takes for a failure: that is logged but not shown. */
  override error(message: string, data?: unknown, showNotification?: boolean | 'force'): void {
    super.error(message, data, this.ended ? false : showNotification)
  }

  /** The client also stops itself when its server fails to start, and nobody handles that this is refused. */
  override stop(timeout?: number): Promise<void> {
    const stopped = super.stop(timeout)
    return this.ended ? stopped.catch(() => undefined) : stopped
  }

  /** Ends the server if it still runs and resolves once it is gone. Rejects when the system refuses to end it. */
  async endServer(): Promise<void> {
    const server = await this.launch
    if (!server || server.exitCode !== null || server.signalCode !== null) return
    let killing = false
    let onExit!: () => void
    let onError!: (error: Error) => void
    const exit = new Promise<void>((resolve, reject) => {
      onExit = resolve
      onError = (error) => { if (killing) reject(error) }
    })
    server.on('exit', onExit).on('error', onError)
    const limit = setTimeout(() => {
      killing = true
      server.kill('SIGKILL')
    }, EXIT_LIMIT_MS)
    try {
      await exit
    } finally {
      clearTimeout(limit)
      server.off('exit', onExit).off('error', onError)
    }
  }
}
