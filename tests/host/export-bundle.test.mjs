import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { commands, host, openDocument, openWorkspace, showDocument } from './extension-host.mjs'

const filesIn = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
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

test('a document opened through a symlinked folder is in the bundle', async (t) => {
  const { root } = await openWorkspace(t, { 'real/book.crv': '{{ one.crv }}\n', 'real/one.crv': 'One.\n' }, 'real/book.crv')
  symlinkSync(join(root, 'real'), join(root, 'link'))
  await showDocument(openDocument(join(root, 'link', 'book.crv'), '{{ one.crv }}\n'))
  await commands.executeCommand('carve.exportBundle')
  assert.deepEqual(filesIn(join(root, 'real', 'book.bundle')), ['real/book.crv', 'real/one.crv'])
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
