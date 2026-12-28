// Stands in for `vscode-languageclient/node.js`: records every client and starts no server.
export const TransportKind = {}
export const State = { Starting: 'starting' }
export const CloseAction = { DoNotRestart: 1, Restart: 2 }
export const DidChangeConfigurationNotification = {}

/** Every client made so far. `failStop` makes the next stop time out, as with a server that is too busy to answer. */
export const servers = { made: [], failStop: false }

export class LanguageClient {
  state = 'initial'
  constructor(id, name, server, options) {
    this.options = options
    servers.made.push(this)
  }
  createDefaultErrorHandler() { return { error() {}, closed: () => ({ action: CloseAction.Restart }) } }
  getFeature() { return { register() {} } }
  /** A second call while the server starts returns the first promise, as in the real client. */
  start() {
    if (this.state === 'starting') return this.started
    this.state = 'starting'
    this.started = new Promise((done) => setTimeout(done, 20)).then(() => { this.state = 'running' })
    return this.started
  }
  async stop() {
    if (this.state !== 'running') throw new Error(`stopped while ${this.state}`)
    this.state = 'stopped'
    if (!servers.failStop) return
    servers.failStop = false
    throw new Error('Stopping the server timed out')
  }
}
