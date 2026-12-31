// Stands in for `vscode-languageclient/node.js`: records every client and starts no server.
import { includeOptionsFor, readIncludeSettings, readWorkspaceTrusted } from '../../node_modules/@markup-carve/carve-lsp/dist/include-settings.js'
import { workspace } from './vscode-stub.mjs'

export const TransportKind = {}
export const State = { Starting: 'starting', Running: 'running' }
export const CloseAction = { DoNotRestart: 1, Restart: 2 }
export const DidChangeConfigurationNotification = {}

/** Every client made so far. `failStop` makes the next stop time out, as with a server that is too busy to answer. */
export const servers = { made: [], failStop: false }

export class LanguageClient {
  state = 'initial'
  /** The settings of every configuration notification. */
  received = []
  listeners = []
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
    this.started = new Promise((done) => setTimeout(done, 20)).then(() => {
      const { initializationOptions } = this.options
      const options = typeof initializationOptions === 'function' ? initializationOptions() : initializationOptions
      this.folders = workspace.workspaceFolders.map((folder) => folder.uri.fsPath)
      this.trusted = readWorkspaceTrusted(options)
      this.read(options)
      this.state = 'running'
      for (const listener of this.listeners) listener({ newState: 'running' })
    })
    return this.started
  }
  isRunning() { return this.state === 'running' }
  onDidChangeState(listener) { this.listeners.push(listener); return { dispose() {} } }
  /** carve-lsp resolves a relative include root whenever settings arrive, and only then. */
  read(settings) { this.settings = readIncludeSettings(settings, undefined, this.folders) }
  async sendNotification(type, { settings }) {
    this.received.push(settings)
    this.read(settings)
  }
  /** The include root carve-lsp enforces for this document now, or undefined when includes are off. */
  includeRoot(document) {
    return includeOptionsFor({
      uri: document.uri.toString(), settings: this.settings, workspaceTrusted: this.trusted, workspaceRoots: this.folders,
    })?.includeRoot
  }
  async stop() {
    if (this.state !== 'running') throw new Error(`stopped while ${this.state}`)
    this.state = 'stopped'
    if (!servers.failStop) return
    servers.failStop = false
    throw new Error('Stopping the server timed out')
  }
}
