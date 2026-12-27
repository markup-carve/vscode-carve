// Stands in for `vscode-languageclient/node.js`: records every client and starts no server.
export const TransportKind = {}
export const DidChangeConfigurationNotification = {}

/** Every client made so far. `failStop` makes the next stop time out, as with a server that is too busy to answer. */
export const servers = { made: [], failStop: false }

export class LanguageClient {
  state = 'initial'
  constructor() { servers.made.push(this) }
  getFeature() { return { register() {} } }
  async start() {
    this.state = 'starting'
    await new Promise((done) => setTimeout(done, 20))
    this.state = 'running'
  }
  async stop() {
    if (this.state !== 'running') throw new Error(`stopped while ${this.state}`)
    this.state = 'stopped'
    if (!servers.failStop) return
    servers.failStop = false
    throw new Error('Stopping the server timed out')
  }
}
