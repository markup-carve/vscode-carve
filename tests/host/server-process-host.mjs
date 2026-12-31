// Runs the built extension with the real `vscode-languageclient` and a scripted server process instead of carve-lsp.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import * as stub from './vscode-stub.mjs'

const projectRoot = fileURLToPath(new URL('../..', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'carve-server-process-'))
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }))
const planFile = join(scratch, 'plan.json')
const startsFile = join(scratch, 'starts.jsonl')
const exitsFile = join(scratch, 'exits.txt')

// The client builds on many more classes and events than the extension; it only needs them to exist.
const clientApi = join(scratch, 'vscode.cjs')
writeFileSync(clientApi, `
const nothing = () => new Proxy(function () {}, {
  get: (target, key) => key === 'then' || key === Symbol.iterator ? undefined : key === 'prototype' ? target.prototype : nothing(),
  apply: () => ({ dispose() {} }),
})
class EventEmitter {
  listeners = new Set()
  event = (listener, self) => { const run = listener.bind(self); this.listeners.add(run); return { dispose: () => this.listeners.delete(run) } }
  fire(value) { for (const listener of [...this.listeners]) listener(value) }
  dispose() { this.listeners.clear() }
}
const messages = globalThis.carveClientMessages = []
const say = async (text) => { messages.push(text) }
const known = {
  EventEmitter,
  version: '1.95.0',
  Disposable: class { constructor(run) { this.run = run } dispose() { this.run?.() } },
  CancellationTokenSource: class { token = { onCancellationRequested: () => ({ dispose() {} }) }; cancel() {} dispose() {} },
  env: { appName: 'stub', language: 'en' },
  window: new Proxy({
    createOutputChannel: () => ({ append() {}, appendLine() {}, show() {}, dispose() {} }),
    showErrorMessage: say, showWarningMessage: say, showInformationMessage: say,
    visibleTextEditors: [], tabGroups: { all: [], onDidChangeTabs: () => ({ dispose() {} }) },
  }, { get: (target, key) => key in target ? target[key] : nothing() }),
  workspace: new Proxy({
    getConfiguration: () => ({ get: (key, fallback) => fallback }),
    textDocuments: [], notebookDocuments: [], workspaceFolders: undefined,
  }, { get: (target, key) => key in target ? target[key] : nothing() }),
}
module.exports = new Proxy(known, {
  get: (target, key) => key in target ? target[key] : /^[A-Z]/.test(String(key)) ? (target[key] = class {}) : nothing(),
})
`)

const server = join(scratch, 'server.cjs')
writeFileSync(server, `
const fs = require('node:fs')
const [planFile, startsFile, exitsFile] = ${JSON.stringify([planFile, startsFile, exitsFile])}
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const earlier = fs.readFileSync(startsFile, 'utf8').split('\\n').filter(Boolean).map(JSON.parse)
const mode = JSON.parse(fs.readFileSync(planFile, 'utf8'))[earlier.length] ?? 'ok'
fs.appendFileSync(startsFile, JSON.stringify({ pid: process.pid, mode, beside: earlier.filter(({ pid }) => alive(pid)).length }) + '\\n')
process.on('exit', () => fs.appendFileSync(exitsFile, process.pid + '\\n'))
process.on('message', ({ id, method }) => {
  if (method === 'initialize' && mode === 'crash') process.exit(1)
  if (method === 'initialize' && mode === 'mute') for (;;);
  if (method === 'initialize') setTimeout(() => process.send({ jsonrpc: '2.0', id, result: { capabilities: {} } }), mode === 'slow' ? 1000 : 0)
  if (method === 'shutdown' && mode === 'hang') for (;;);
  if (method === 'shutdown') process.send({ jsonrpc: '2.0', id, result: null })
  if (method === 'exit') process.exit(0)
})
`)

registerHooks({
  resolve: (specifier, context, next) => {
    if (specifier !== 'vscode') return next(specifier, context)
    const inClient = context.parentURL?.includes('/node_modules/')
    return { url: inClient ? pathToFileURL(clientApi).href : new URL('./vscode-stub.mjs', import.meta.url).href, shortCircuit: true }
  },
})

const { activate } = await import('../../dist/extension.js')
stub.host.reset()
export const activateExtension = () => activate({
  subscriptions: [],
  extension: { packageJSON: {} },
  extensionPath: projectRoot,
  extensionUri: stub.Uri.file(projectRoot),
  asAbsolutePath: (relative) => basename(relative) === 'server.js' ? server : join(projectRoot, relative),
})
await activateExtension()
/** The notifications the client showed. */
export const clientMessages = globalThis.carveClientMessages

/**
 * Turns the server on. `modes` is what each one does, in the order they start; any further one works:
 * `crash` and `mute` (hang) at the first request, `slow` answers it late, `hang` hangs on the stop request.
 */
export function plan(...modes) {
  stub.host.settings['carve.lsp.enabled'] = true
  writeFileSync(planFile, JSON.stringify(modes))
  writeFileSync(startsFile, '')
  writeFileSync(exitsFile, '')
  clientMessages.length = 0
}

/** The servers that ended by themselves rather than being killed. */
export const exits = () => readFileSync(exitsFile, 'utf8').split('\n').filter(Boolean).map(Number)

/** Every server so far, with how many earlier ones still ran `beside` it when it started. */
export const starts = () => readFileSync(startsFile, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
export const isAlive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
export const { commands, host } = stub
