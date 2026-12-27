import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { commands, editDocument, fire, host, openDocument, openWorkspace, showDocument, until, workspace } from './extension-host.mjs'

// Only a render debounce is ever pending here; closing the panel clears it.
after(() => host.panel?.dispose())

const { readSync } = fs
let reads = 0
fs.readSync = (...args) => { reads++; return readSync(...args) }
syncBuiltinESMExports()

const body = () => /<main[^>]*>([\s\S]*?)<\/main>/.exec(host.panel?.webview.html ?? '')?.[1] ?? ''
const live = () => host.watchers.filter((watcher) => !watcher.disposed)

async function preview(text) {
  await commands.executeCommand('carve.openPreview')
  await until(() => body().includes(text), `the preview to show ${text}`)
}

test('changing an include setting renders the open preview again', async (t) => {
  await openWorkspace(t, { 'book.crv': '{{ one.crv }}\n\n{{ gone.crv }}\n', 'one.crv': 'Child body.\n' }, 'book.crv')
  await preview('Child body.')
  assert.equal(host.diagnostics.size, 1)
  host.settings['carve.includes.enabled'] = 'off'
  await fire('configuration', { affectsConfiguration: (key) => key === 'carve.includes' })
  await until(() => body().includes('{{ one.crv }}'), 'the directive as written')
  assert.equal(host.diagnostics.size, 0)
  assert.deepEqual(live(), [])
})

test('closing the preview drops its include diagnostics and watchers', async (t) => {
  await openWorkspace(t, { 'book.crv': 'Here.\n\n{{ gone.crv }}\n' }, 'book.crv')
  await preview('Here.')
  assert.equal(host.diagnostics.size, 1)
  assert.equal(live().length, 1)
  host.panel.dispose()
  assert.equal(host.diagnostics.size, 0)
  assert.deepEqual(live(), [])
})

test('closing the preview during a render leaves nothing behind', async (t) => {
  const { root } = await openWorkspace(t, { 'book.crv': '{{ gone.crv }}\n\n{{ one.crv }}\n', 'one.crv': 'One.\n' }, 'book.crv')
  const child = fs.realpathSync(join(root, 'one.crv'))
  let opened = 0
  const { openSync } = fs
  fs.openSync = (path, ...rest) => { if (path === child) opened++; return openSync(path, ...rest) }
  syncBuiltinESMExports()
  t.after(() => { fs.openSync = openSync; syncBuiltinESMExports() })
  const failures = []
  const record = (error) => failures.push(error)
  process.on('unhandledRejection', record)
  t.after(() => process.off('unhandledRejection', record))
  await commands.executeCommand('carve.openPreview')
  host.panel.dispose()
  await new Promise((done) => setTimeout(done, 200))
  assert.deepEqual(failures, [])
  assert.equal(opened, 0, 'the closed preview still read its include')
  assert.equal(host.diagnostics.size, 0)
  assert.deepEqual(live(), [])
})

test('switching the preview drops the diagnostics of the document it left', async (t) => {
  const { root, document } = await openWorkspace(t, { 'book.crv': 'Here.\n\n{{ gone.crv }}\n', 'other.crv': 'Other.\n' }, 'book.crv')
  await preview('Here.')
  assert.ok(host.diagnostics.has(document.uri.toString()))
  await showDocument(openDocument(join(root, 'other.crv'), 'Other.\n'))
  await until(() => body().includes('Other.'), 'the other document')
  assert.equal(host.diagnostics.has(document.uri.toString()), false)
  assert.deepEqual(live(), [])
})

test('an include outside the workspace folder is watched through its own folder', async (t) => {
  const { root } = await openWorkspace(t, { 'ws/book.crv': '{{ ../shared/a[1].crv }}\n', 'shared/a[1].crv': 'Shared.\n' }, 'ws/book.crv')
  host.settings['carve.includes.includeRoot'] = root
  await preview('Shared.')
  const [{ pattern }] = live()
  assert.equal(pattern.baseUri?.fsPath, join(root, 'shared'), 'a plain string pattern only matches inside the workspace')
  assert.equal(pattern.pattern, 'a[[]1[]].crv')
})

test('an unchanged include is read once across renders', async (t) => {
  const { document } = await openWorkspace(t, { 'book.crv': 'First.\n\n{{ one.crv }}\n', 'one.crv': 'Child body.\n' }, 'book.crv')
  await preview('First.')
  reads = 0
  await editDocument(document, 'Second.\n\n{{ one.crv }}\n')
  await until(() => body().includes('Second.'), 'the edited text')
  assert.match(body(), /Child body\./)
  assert.equal(reads, 0)
})

test('a file replaced under the same modification time is shown', async (t) => {
  const { root, document } = await openWorkspace(t, { 'book.crv': 'First.\n\n{{ one.crv }}\n', 'one.crv': 'Old.\n' }, 'book.crv')
  const child = join(root, 'one.crv')
  const replace = (text) => { fs.writeFileSync(child, text); fs.utimesSync(child, 1e9, 1e9) }
  replace('Old.\n')
  await preview('Old.')
  replace('Longer text.\n')
  await editDocument(document, 'Second.\n\n{{ one.crv }}\n')
  await until(() => body().includes('Second.'), 'the edited text')
  assert.match(body(), /Longer text\./)
  // Same size as well: only the watcher can tell.
  replace('LONGER TEXT.\n')
  live()[0].fire('change')
  await until(() => body().includes('LONGER TEXT.'), 'the replaced file')
})

test('a file replaced while includes are off is shown once they are on again', async (t) => {
  const { root } = await openWorkspace(t, { 'book.crv': '{{ one.crv }}\n', 'one.crv': 'Old.\n' }, 'book.crv')
  const replace = (text) => { fs.writeFileSync(join(root, 'one.crv'), text); fs.utimesSync(join(root, 'one.crv'), 1e9, 1e9) }
  const set = async (enabled) => {
    host.settings['carve.includes.enabled'] = enabled
    await fire('configuration', { affectsConfiguration: (key) => key === 'carve.includes' })
  }
  replace('Old.\n')
  await preview('Old.')
  await set('off')
  await until(() => body().includes('{{ one.crv }}'), 'the directive as written')
  replace('New.\n')
  await set('on')
  await until(() => /Old|New/.test(body()), 'the include')
  assert.match(body(), /New\./)
})

test('an unsaved child is shown before its cached file, and the file again once it closes', async (t) => {
  const { root } = await openWorkspace(t, { 'book.crv': '{{ one.crv }}\n', 'one.crv': 'Saved.\n' }, 'book.crv')
  await preview('Saved.')
  const child = openDocument(join(root, 'one.crv'), 'Saved.\n')
  await editDocument(child, 'Edited.\n')
  await until(() => body().includes('Edited.'), 'the unsaved text')
  workspace.textDocuments.splice(workspace.textDocuments.indexOf(child), 1)
  await fire('closeText', child)
  await until(() => body().includes('Saved.'), 'the saved text')
})

test('a wiki link of an included file opens the page beside that file', async (t) => {
  await openWorkspace(t, {
    'main.crv': ':wiki[Root]\n\n{{ sub/child.crv }}\n',
    'sub/child.crv': 'See :wiki[Other] and [l](other.crv).\n',
  }, 'main.crv')
  await preview('See')
  assert.deepEqual([...body().matchAll(/<a href="([^"]*)"/g)].map((match) => match[1]), ['root', 'sub/other', 'sub/other.crv'])
})
