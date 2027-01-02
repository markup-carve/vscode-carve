// The part of the `vscode` module that dist/extension.js uses, backed by the real file system.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export class Uri {
  constructor(scheme, uriPath) { this.scheme = scheme; this.path = uriPath }
  static file(fsPath) { return new Uri('file', fsPath) }
  static parse(text) { return text.startsWith('file:') ? Uri.file(fileURLToPath(text)) : new Uri(...text.split(/:(.*)/s)) }
  static joinPath(base, ...parts) { return base.with({ path: path.posix.join(base.path, ...parts) }) }
  get fsPath() { return this.path }
  with(change) { return new Uri(change.scheme ?? this.scheme, change.path ?? this.path) }
  toString() { return this.scheme === 'file' ? pathToFileURL(this.path).href : `${this.scheme}:${this.path}` }
}
export class Position {
  constructor(line, character) { this.line = line; this.character = character }
  isEqual(other) { return this.line === other.line && this.character === other.character }
}
export class Range {
  constructor(a, b, c, d) {
    [this.start, this.end] = typeof a === 'number' ? [new Position(a, b), new Position(c, d)] : [a, b]
  }
}
export class Selection extends Range {
  constructor(anchor, active) { super(anchor, active); this.anchor = anchor; this.active = active }
}
export class Diagnostic {
  constructor(range, message, severity) { Object.assign(this, { range, message, severity }) }
}
export class RelativePattern {
  constructor(base, pattern) { this.baseUri = typeof base === 'string' ? Uri.file(base) : base; this.pattern = pattern }
}
export class ThemeColor {}
export const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 }
export const ViewColumn = { Beside: -2 }
export const TextEditorRevealType = { AtTop: 3 }

const listeners = new Map()
const event = (name) => (listener) => {
  const set = listeners.get(name) ?? new Set()
  listeners.set(name, set.add(listener))
  return { dispose: () => set.delete(listener) }
}
export async function fire(name, payload) {
  for (const listener of [...(listeners.get(name) ?? [])]) await listener(payload)
}

/** What a test sets up and reads back. */
export const host = {
  settings: {},
  saveTarget: undefined,
  log: [],
  messages: [],
  commands: new Map(),
  watchers: [],
  diagnostics: new Map(),
  panel: undefined,
  reset() {
    Object.assign(this, { settings: { 'carve.lsp.enabled': false }, saveTarget: undefined })
    this.log.length = this.messages.length = 0
    workspace.textDocuments.length = 0
    workspace.workspaceFolders = []
    window.activeTextEditor = undefined
    window.visibleTextEditors = []
  },
}

export function openDocument(fsPath, text, languageId = 'carve') {
  const uri = Uri.file(fsPath)
  const document = {
    uri, languageId, version: 1, isUntitled: false, fileName: fsPath, text,
    getText: () => document.text,
    get lineCount() { return document.text.split('\n').length },
    positionAt(offset) {
      const before = document.text.slice(0, offset).split('\n')
      return new Position(before.length - 1, before.at(-1).length)
    },
    save: async () => true,
  }
  workspace.textDocuments.push(document)
  return document
}

export async function editDocument(document, text) {
  document.text = text
  document.version++
  await fire('changeText', { document, contentChanges: [] })
}

export async function showDocument(document) {
  const at = new Position(0, 0)
  const editor = { document, selection: new Selection(at, at), selections: [new Selection(at, at)], visibleRanges: [], setDecorations() {} }
  window.activeTextEditor = editor
  window.visibleTextEditors = [editor]
  await fire('activeEditor', editor)
  return editor
}

const lookup = (key, fallback) => (host.settings[key] === undefined ? fallback : host.settings[key])
export const workspace = {
  isTrusted: true,
  textDocuments: [],
  workspaceFolders: [],
  getWorkspaceFolder: (uri) => workspace.workspaceFolders.find((folder) => uri.path.startsWith(`${folder.uri.path}/`)),
  getConfiguration: (section) => ({
    get: (key, fallback) => lookup(`${section}.${key}`, fallback),
    inspect: (key) => ({ globalValue: lookup(`${section}.${key}`) }),
  }),
  openTextDocument: async (uri) => {
    const open = workspace.textDocuments.find((document) => document.uri.toString() === uri.toString())
    return open ?? openDocument(uri.fsPath, await readFile(uri.fsPath, 'utf8'), 'plaintext')
  },
  createFileSystemWatcher(pattern) {
    const handlers = { change: [], create: [], delete: [] }
    const on = (kind) => (listener) => { handlers[kind].push(listener); return { dispose() {} } }
    const watcher = {
      pattern, disposed: false,
      onDidChange: on('change'), onDidCreate: on('create'), onDidDelete: on('delete'),
      fire: (kind) => { for (const listener of handlers[kind]) listener() },
      dispose() { watcher.disposed = true },
    }
    host.watchers.push(watcher)
    return watcher
  },
  fs: {
    stat: (uri) => stat(uri.fsPath),
    readFile: (uri) => readFile(uri.fsPath),
    async writeFile(uri, bytes) {
      host.log.push(`write ${uri.fsPath}`)
      await mkdir(path.dirname(uri.fsPath), { recursive: true })
      await writeFile(uri.fsPath, bytes)
    },
  },
  onDidChangeConfiguration: event('configuration'),
  onDidChangeWorkspaceFolders: event('workspaceFolders'),
  onDidChangeTextDocument: event('changeText'),
  onDidOpenTextDocument: event('openText'),
  onDidCloseTextDocument: event('closeText'),
}

const say = (severity) => async (text) => { host.messages.push({ severity, text }) }
export const window = {
  activeTextEditor: undefined,
  visibleTextEditors: [],
  createTextEditorDecorationType: () => ({ dispose() {} }),
  showInformationMessage: say('info'),
  showWarningMessage: say('warning'),
  showErrorMessage: say('error'),
  showSaveDialog: async () => { host.log.push('save dialog'); return host.saveTarget && Uri.file(host.saveTarget) },
  showTextDocument: async (document) => showDocument(document),
  createWebviewPanel() {
    const disposal = []
    const webview = {
      cspSource: 'stub:', options: {}, html: '', posted: [],
      asWebviewUri: (uri) => uri,
      onDidReceiveMessage: (listener) => { webview.receive = listener; return { dispose() {} } },
      postMessage: async (message) => { webview.posted.push(message) },
    }
    host.panel = {
      title: '', webview,
      onDidDispose: (listener) => { disposal.push(listener) },
      dispose() { host.panel = undefined; for (const listener of disposal) listener() },
    }
    return host.panel
  },
  onDidChangeActiveTextEditor: event('activeEditor'),
  onDidChangeVisibleTextEditors: event('visibleEditors'),
  onDidChangeTextEditorVisibleRanges: event('visibleRanges'),
  onDidChangeTextEditorSelection: event('selection'),
}

export const commands = {
  registerCommand(id, run) { host.commands.set(id, run); return { dispose() {} } },
  executeCommand: async (id, ...args) => host.commands.get(id)?.(...args),
}
export const env = { clipboard: { writeText: async (text) => { host.clipboard = text } }, openExternal: async () => true }
export const languages = {
  registerColorProvider: () => ({ dispose() {} }),
  createDiagnosticCollection: () => ({
    set: (uri, list) => host.diagnostics.set(uri.toString(), list),
    delete: (uri) => host.diagnostics.delete(uri.toString()),
    clear: () => host.diagnostics.clear(),
    dispose() {},
  }),
}
