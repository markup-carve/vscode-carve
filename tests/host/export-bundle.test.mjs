import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, symlinkSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { commands, host, openDocument, openWorkspace, showDocument, workspace } from './extension-host.mjs'
import { Uri } from './vscode-stub.mjs'

const filesIn = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort()

test('a document outside a narrower include root is in the bundle', async (t) => {
  const { root } = await openWorkspace(t, {
    'book.crv': '{{ examples/demo.crv }}\n',
    'examples/demo.crv': 'Demo.\n',
  }, 'book.crv')
  host.settings['carve.includes.includeRoot'] = join(root, 'examples')
  await commands.executeCommand('carve.exportBundle')
  assert.deepEqual(filesIn(join(root, 'book.bundle')), ['book.crv', 'examples/demo.crv'])
})

test('a document opened through a symlinked folder keeps directives that point inside and above it', async (t) => {
  const source = '{{ one.crv }}\n\n{{ ../two.crv }}\n'
  const { root } = await openWorkspace(t, { 'tree/real/book.crv': source, 'tree/real/one.crv': 'One.\n', 'two.crv': 'Two.\n' }, 'tree/real/book.crv')
  symlinkSync(join(root, 'tree', 'real'), join(root, 'link'))
  await showDocument(openDocument(join(root, 'link', 'book.crv'), source))
  await commands.executeCommand('carve.exportBundle')
  assert.deepEqual(filesIn(join(root, 'link', 'book.bundle')), ['link/book.crv', 'link/one.crv', 'two.crv'])
})

test('a workspace opened through a symlink keeps its layout', async (t) => {
  const { root } = await openWorkspace(t, { 'real/ch/book.crv': '{{ ../one.crv }}\n', 'real/one.crv': 'One.\n' }, 'real/ch/book.crv')
  symlinkSync(join(root, 'real'), join(root, 'link'))
  workspace.workspaceFolders = [{ uri: Uri.file(join(root, 'link')) }]
  await showDocument(openDocument(join(root, 'link', 'ch', 'book.crv'), '{{ ../one.crv }}\n'))
  await commands.executeCommand('carve.exportBundle')
  assert.deepEqual(filesIn(join(root, 'link', 'ch', 'book.bundle')), ['ch/book.crv', 'one.crv'])
})

test('an included file whose selection is empty is in the bundle, with its edits', async (t) => {
  const { root } = await openWorkspace(t, { 'book.crv': '{{ one.crv @lines:2-2 }}\n', 'one.crv': 'One.\nTwo.\n' }, 'book.crv')
  openDocument(join(root, 'one.crv'), 'Edited.\n\n')
  await commands.executeCommand('carve.exportBundle')
  assert.equal(readFileSync(join(root, 'book.bundle', 'one.crv'), 'utf8'), 'Edited.\n\n')
  assert.deepEqual(host.messages.map((message) => message.severity), ['info'])
})

test('the bundle holds the edited text of open children, nested ones included', async (t) => {
  const { root } = await openWorkspace(t, {
    'book.crv': '{{ one.crv }}\n',
    'one.crv': 'Saved one.\n',
    'nested.crv': 'Saved nested.\n',
  }, 'book.crv')
  openDocument(join(root, 'one.crv'), 'Edited one.\n\n{{ nested.crv }}\n')
  openDocument(join(root, 'nested.crv'), 'Edited nested.\n')
  await commands.executeCommand('carve.exportBundle')
  assert.equal(readFileSync(join(root, 'book.bundle', 'one.crv'), 'utf8'), 'Edited one.\n\n{{ nested.crv }}\n')
  assert.equal(readFileSync(join(root, 'book.bundle', 'nested.crv'), 'utf8'), 'Edited nested.\n')
})

test('an absolute include path reaches the copy in the bundle, also from an included file', async (t) => {
  const { root } = await openWorkspace(t, { 'book.crv': '', 'parts/one.crv': '', 'parts/my two.crv': 'Two.\n' }, 'book.crv')
  host.settings['carve.includes.allowAbsolute'] = true
  openDocument(join(root, 'parts', 'one.crv'), `\uFEFFé 😀\n\n> {{ "${root}/parts/my two.crv" @lines:1-1 }}\n`)
  const book = `= Café\n\n{title="${root}/parts/one.crv"}\n{{ ${root}/parts/one.crv }}\n\n{{ parts/one.crv }}\n\nKeep ${root}/parts/one.crv\n`
  await showDocument(openDocument(join(root, 'book.crv'), book))
  await commands.executeCommand('carve.exportBundle')
  const read = (name) => readFileSync(join(root, 'book.bundle', name), 'utf8')
  assert.equal(read('book.crv'), book.replace(`{{ ${root}/`, '{{ '))
  assert.equal(read('parts/one.crv'), '\uFEFFé 😀\n\n> {{ "my two.crv" @lines:1-1 }}\n')
  assert.deepEqual(host.messages.map(({ severity }) => severity), ['info'])
  assert.match(host.messages[0].text, /2 absolute include paths are written relative to the file that holds them/)
})

test('only the path of an include is written anew, in any of its spellings', async (t) => {
  const { root } = await openWorkspace(t, { 'book.crv': '', 'data.csv': 'x\n1\n', 'a(b.crv': 'A.\n', 'c d.crv': 'C.\n', '$intro': 'I.\n' }, 'book.crv')
  host.settings['carve.includes.allowAbsolute'] = true
  openDocument(join(root, 'data.csv'), `{{ ${root}/data.csv }}\n1\n`)
  const book = `{table}\n{{ ${root}/data.csv @cols:"{{ ${root}/data.csv }}" @code:csv }}\n\n{{ "${root}/a\\(b.crv" }}\n\n{{ “${root}/c d.crv” }}\n\n{{ ${root}/$intro }}\n`
  await showDocument(openDocument(join(root, 'book.crv'), book))
  await commands.executeCommand('carve.exportBundle')
  const written = readFileSync(join(root, 'book.bundle', 'book.crv'), 'utf8')
  assert.match(written, /\{\{ "a\(b\.crv" \}\}\n\n\{\{ "c d\.crv" \}\}\n\n\{\{ "\$intro" \}\}\n$/)
  assert.ok(written.startsWith(`{table}\n{{ data.csv @cols:"{{ ${root}/data.csv }}" @code:csv }}\n`), written)
})

const failing = {
  section: ['{{ one.crv #absent }}\n', 'Include "one.crv" was not expanded: no heading or block has the id absent.'],
  lines: ['{{ one.crv @lines:90-99 }}\n', 'Include "one.crv" was not expanded: @lines starts past the last line of the file.'],
  cycle: ['{{ loop.crv }}\n', 'Include "book.crv" was not expanded: it would include a file that is already being included.'],
}

for (const [kind, [source, reason]] of Object.entries(failing)) {
  for (const command of ['carve.exportHtml', 'carve.exportMarkdown', 'carve.exportFlattened', 'carve.copyFlattened', 'carve.exportBundle']) {
    test(`${command} warns about a failed ${kind} include`, async (t) => {
      const { root } = await openWorkspace(t, { 'book.crv': source, 'one.crv': '# One\n', 'loop.crv': '{{ book.crv }}\n' }, 'book.crv')
      host.saveTarget = join(root, 'out.txt')
      await commands.executeCommand(command)
      const warnings = host.messages.filter((message) => message.severity === 'warning').map((message) => message.text)
      assert.ok(warnings.some((text) => text.includes(reason)), JSON.stringify(host.messages))
    })
  }
}

test('an include whose selected lines are blank is not reported as a failure', async (t) => {
  const { root } = await openWorkspace(t, { 'book.crv': '{{ one.crv @lines:2-2 }}\n', 'one.crv': 'One.\n\nMore.\n' }, 'book.crv')
  host.saveTarget = join(root, 'out.html')
  await commands.executeCommand('carve.exportHtml')
  await commands.executeCommand('carve.exportFlattened')
  assert.deepEqual(host.messages.filter((message) => message.severity !== 'info'), [])
})
