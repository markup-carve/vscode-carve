// Runs the built extension (dist/extension.js) in plain Node, with ./vscode-stub.mjs as its `vscode` module.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(here, '..', '..')
const stubbed = new Map([
  ['vscode', new URL('./vscode-stub.mjs', import.meta.url).href],
  ['vscode-languageclient/node.js', 'data:text/javascript,export class LanguageClient {}; export const TransportKind = {}; export const DidChangeConfigurationNotification = {}'],
])
registerHooks({
  resolve: (specifier, context, next) =>
    stubbed.has(specifier) ? { url: stubbed.get(specifier), shortCircuit: true } : next(specifier, context),
})

const stub = await import('./vscode-stub.mjs')
const { activate } = await import('../../dist/extension.js')
stub.host.reset()
await activate({
  subscriptions: [],
  extensionPath: projectRoot,
  extensionUri: stub.Uri.file(projectRoot),
  asAbsolutePath: (relative) => join(projectRoot, relative),
})

/** A temporary workspace holding `files`, with `main` open and focused in the reset host. */
export async function openWorkspace(t, files, main) {
  stub.host.panel?.dispose()
  stub.host.reset()
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'carve-host-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), source)
  }
  stub.workspace.workspaceFolders = [{ uri: stub.Uri.file(root) }]
  const document = stub.openDocument(join(root, main), files[main])
  await stub.showDocument(document)
  return { root, document }
}

/** Poll until `check` is truthy, for work the extension starts without returning a promise. */
export async function until(check, what) {
  for (let waited = 0; waited < 5000; waited += 20) {
    const value = check()
    if (value) return value
    await new Promise((done) => setTimeout(done, 20))
  }
  throw new Error(`timed out waiting for ${what}`)
}

export const { commands, editDocument, fire, host, openDocument, showDocument, window, workspace } = stub
