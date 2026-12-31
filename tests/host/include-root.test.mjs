// The include root the preview, the exports and carve-lsp enforce while settings and directories change.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, renameSync, symlinkSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { commands, editDocument, fire, host, openDocument, openWorkspace, until, Uri, workspace } from './extension-host.mjs'
import { servers } from './language-client-stub.mjs'

after(() => host.panel?.dispose())

const source = (label) => `${label}.\n\n{{ out.crv }}\n`
const files = { 'main.crv': source('First'), 'out.crv': 'Outside.\n', 'book/in.crv': 'Inside.\n' }
const change = (section) => fire('configuration', { affectsConfiguration: (name) => name === section })
const html = () => host.panel?.webview.html ?? ''
const server = () => servers.made.at(-1)

async function open(t, { root = 'book', lsp = true, contents = files } = {}) {
  const opened = await openWorkspace(t, contents, 'main.crv')
  host.settings['carve.includes.includeRoot'] = root
  await change('carve.includes')
  if (!lsp) return opened
  t.after(async () => {
    host.settings['carve.lsp.enabled'] = false
    await commands.executeCommand('carve.restartLanguageServer')
  })
  host.settings['carve.lsp.enabled'] = true
  await commands.executeCommand('carve.restartLanguageServer')
  return opened
}

/** What the client does on every VS Code settings change, whatever section it is in. */
async function anySettingsChange() {
  await change('editor.fontSize')
  await server().options.middleware.workspace.didChangeConfiguration()
}

async function rootEvent(path, kind) {
  const watching = host.watchers.filter(({ disposed, pattern }) =>
    !disposed && pattern.baseUri && join(pattern.baseUri.fsPath, pattern.pattern) === path)
  assert.notEqual(watching.length, 0, `${path} is watched`)
  for (const watcher of watching) watcher.fire(kind)
}

async function previewShows(document, label) {
  await editDocument(document, source(label))
  if (!host.panel) await commands.executeCommand('carve.openPreview')
  await until(() => html().includes(`${label}.`), `the preview of ${label}`)
}

test('without a language server, a root set while the preview is open still contains it once it is renamed', async (t) => {
  const { root, document } = await open(t, { root: '', lsp: false })
  await previewShows(document, 'Wide')
  assert.match(html(), /Outside\./)
  host.settings['carve.includes.includeRoot'] = 'book'
  await change('carve.includes')
  await until(() => !html().includes('Outside.'), 'the narrower root')
  renameSync(join(root, 'book'), join(root, 'gone'))
  await previewShows(document, 'Renamed')
  assert.doesNotMatch(html(), /Outside\./)
  host.saveTarget = join(root, 'main.html')
  await commands.executeCommand('carve.copyFlattened')
  assert.doesNotMatch(host.clipboard ?? '', /Outside\./)
  assert.match(host.messages.at(-1).text, /carve\.includes\.includeRoot/)
})

test('a root missing at startup keeps the server off until its directory is created', async (t) => {
  const { root, document } = await open(t, { root: 'later' })
  assert.equal(server().includeRoot(document), undefined)
  mkdirSync(join(root, 'later'))
  await rootEvent(join(root, 'later'), 'create')
  await until(() => server().includeRoot(document) === join(root, 'later'), 'the server to use the new directory')
  assert.equal(server().received.length, 1)
})

test('a render tells the server about a root that no watcher reported', async (t) => {
  const { root, document } = await open(t, { root: 'later' })
  mkdirSync(join(root, 'later'))
  await previewShows(document, 'Created')
  assert.equal(server().includeRoot(document), join(root, 'later'))
})

test('an unrelated settings change never widens the root of the server', async (t) => {
  const { root, document } = await open(t)
  assert.equal(server().includeRoot(document), join(root, 'book'))
  await anySettingsChange()
  assert.equal(server().received.length, 0)
  renameSync(join(root, 'book'), join(root, 'gone'))
  for (let i = 0; i < 2; i++) {
    await anySettingsChange()
    assert.equal(server().includeRoot(document), undefined)
  }
  renameSync(join(root, 'gone'), join(root, 'book'))
  await anySettingsChange()
  assert.equal(server().includeRoot(document), join(root, 'book'))
})

test('a changed setting that needs no restart still reaches the server', async (t) => {
  await open(t)
  host.settings['carve.lint.upgrade'] = true
  await anySettingsChange()
  assert.equal(server().received.at(-1).carve.lint.upgrade, true)
})

test('a server that restarts by itself after a crash reads the root as it is then', async (t) => {
  const { root, document } = await open(t)
  renameSync(join(root, 'book'), join(root, 'gone'))
  await server().start()
  assert.equal(server().includeRoot(document), undefined)
})

test('a root that disappears while the server starts turns includes off once it runs', async (t) => {
  const { root, document } = await open(t)
  const { read } = server()
  server().read = function (settings) {
    this.read = read
    renameSync(join(root, 'book'), join(root, 'gone'))
    this.read(settings)
  }
  await server().start()
  assert.equal(server().includeRoot(document), undefined)
})

test('a removed parent of a nested root is noticed', async (t) => {
  const { root, document } = await open(t, { root: 'docs/book', contents: { ...files, 'docs/book/in.crv': 'In.\n' } })
  assert.equal(server().includeRoot(document), join(root, 'docs/book'))
  renameSync(join(root, 'docs'), join(root, 'gone'))
  await rootEvent(join(root, 'docs'), 'delete')
  await until(() => server().received.length === 1, 'the notification')
  await anySettingsChange()
  assert.equal(server().includeRoot(document), undefined)
})

test('a root that is gone only while the server reads its settings narrows it again', async (t) => {
  const { root, document } = await open(t)
  const { read } = server()
  server().read = function (settings) {
    this.read = read
    renameSync(join(root, 'book'), join(root, 'gone'))
    this.read(settings)
    renameSync(join(root, 'gone'), join(root, 'book'))
  }
  await server().start()
  await rootEvent(join(root, 'book'), 'change')
  await until(() => server().includeRoot(document) === join(root, 'book'), 'the root to be read again')
})

test('a missing directory behind a symlinked root is noticed once it is created', async (t) => {
  const { root, document } = await open(t, { root: 'link' })
  symlinkSync('generated', join(root, 'link'))
  await rootEvent(join(root, 'link'), 'create')
  assert.equal(server().includeRoot(document), undefined)
  mkdirSync(join(root, 'generated'))
  await rootEvent(join(root, 'generated'), 'create')
  await until(() => server().includeRoot(document) === join(root, 'generated'), 'the directory behind the symlink')
})

test('a replaced root shows its new files, even with the same time and size', async (t) => {
  const contents = { 'main.crv': 'Main.\n\n{{ book/in.crv }}\n', 'book/in.crv': 'Old.\n', 'next/in.crv': 'New.\n' }
  const { root } = await open(t, { lsp: false, contents })
  for (const name of ['book', 'next']) utimesSync(join(root, name, 'in.crv'), 1e9, 1e9)
  await commands.executeCommand('carve.openPreview')
  await until(() => html().includes('Old.'), 'the first files')
  renameSync(join(root, 'book'), join(root, 'gone'))
  renameSync(join(root, 'next'), join(root, 'book'))
  await rootEvent(join(root, 'book'), 'change')
  await until(() => html().includes('New.'), 'the files of the new directory')
})

test('a relative root that leaves the workspace folder keeps includes off', async (t) => {
  const { document } = await open(t, { root: '../' })
  assert.equal(server().includeRoot(document), undefined)
  await previewShows(document, 'Left')
  assert.doesNotMatch(html(), /Outside\./)
})

test('a folder without the relative root keeps the server off for every folder', async (t) => {
  const { root } = await openWorkspace(t, { 'a/book/in.crv': 'In.\n', 'a/main.crv': 'A.\n', 'b/main.crv': source('B'), 'b/out.crv': 'Outside.\n' }, 'a/main.crv')
  workspace.workspaceFolders = [{ uri: Uri.file(join(root, 'a')) }]
  host.settings['carve.includes.includeRoot'] = 'book'
  host.settings['carve.lsp.enabled'] = true
  t.after(async () => {
    host.settings['carve.lsp.enabled'] = false
    await commands.executeCommand('carve.restartLanguageServer')
  })
  await commands.executeCommand('carve.restartLanguageServer')
  const inB = openDocument(join(root, 'b/main.crv'), source('B'))
  const before = servers.made.length
  workspace.workspaceFolders = [...workspace.workspaceFolders, { uri: Uri.file(join(root, 'b')) }]
  await fire('workspaceFolders', {})
  assert.equal(servers.made.length, before + 1)
  assert.equal(server().includeRoot(inB), undefined)
  mkdirSync(join(root, 'b/book'))
  await rootEvent(join(root, 'b/book'), 'create')
  await until(() => server().includeRoot(inB) === join(root, 'b/book'), 'the root of the second folder')
})
