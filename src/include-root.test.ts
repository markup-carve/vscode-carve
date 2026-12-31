import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { enforcedIncludes, relativeRootPaths, type IncludeSettingsModule } from './include-root.js'
import { carveInitializationOptions } from './includes.js'

const lspDist = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', '@markup-carve', 'carve-lsp', 'dist')
const settings = (await import(pathToFileURL(join(lspDist, 'include-settings.js')).href)) as IncludeSettingsModule
const sentFor = (includeRoot: string) => carveInitializationOptions({ includes: { includeRoot }, workspaceTrusted: true })

function workspace(context: { after(run: () => void): void }): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'carve-root-')))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('only a relative root that does not resolve in every folder turns the server off', (context) => {
  const root = workspace(context)
  const [a, b] = ['a', 'b'].map((name) => join(root, name)) as [string, string]
  mkdirSync(join(a, 'book'), { recursive: true })
  mkdirSync(b)
  symlinkSync(b, join(a, 'link'))
  const enabled = (value: string, folders: string[]) => enforcedIncludes(settings, sentFor(value), folders).payload.carve.includes.enabled
  assert.equal(enabled('', [a, b]), 'auto')
  assert.equal(enabled('book', [a]), 'auto')
  assert.equal(enabled('book', [a, b]), 'off')
  assert.equal(enabled('link', [a]), 'off')
  assert.equal(enabled('../b', [a]), 'off')
  assert.equal(enabled(join(root, 'missing'), [a]), 'auto')
  const gate = (folder: string) => settings.includeOptionsFor({
    uri: pathToFileURL(join(folder, 'main.crv')).href,
    settings: enforcedIncludes(settings, sentFor('book'), [a, b]).settings,
    workspaceTrusted: true,
    workspaceRoots: [a, b],
  })?.includeRoot
  assert.equal(gate(a), join(a, 'book'))
  assert.equal(gate(b), undefined)
})

test('the watched paths are the root and its parents inside each folder', () => {
  const paths = (value: string) => relativeRootPaths(sentFor(value), ['/a', '/b'])
  assert.deepEqual(paths('docs/./book/'), ['/a/docs', '/a/docs/book', '/b/docs', '/b/docs/book'])
  for (const value of ['', '.', '../b', '/a/book']) assert.deepEqual(paths(value), [])
})

test('the watched paths follow symlinks, also to a missing directory and in a loop', (context) => {
  const root = workspace(context)
  symlinkSync('generated/book', join(root, 'book'))
  symlinkSync('two', join(root, 'one'))
  symlinkSync('one', join(root, 'two'))
  symlinkSync(tmpdir(), join(root, 'out'))
  const paths = (value: string) => relativeRootPaths(sentFor(value), [root]).map((path) => path.slice(root.length + 1))
  assert.deepEqual(paths('book/part'), ['book', 'generated', 'generated/book', 'generated/book/part'])
  assert.deepEqual(paths('one'), ['one', 'two'])
  assert.deepEqual(paths('out/part'), ['out'])
  mkdirSync(join(root, 'dir'))
  symlinkSync('dir', join(root, 'twice'))
  symlinkSync('../twice/other', join(root, 'dir/sub'))
  assert.ok(paths('twice/sub').includes('dir/other'))
  for (let i = 0; i < 100; i++) symlinkSync(`chain${i + 1}`, join(root, `chain${i}`))
  assert.equal(paths('chain0').length, 41)
})

test('a relative symlink in a folder that is itself a symlink is followed from the real folder', (context) => {
  const root = workspace(context)
  mkdirSync(join(root, 'deep/ws'), { recursive: true })
  symlinkSync('deep/ws', join(root, 'alias'))
  symlinkSync('../ws/gen', join(root, 'deep/ws/up'))
  assert.deepEqual(relativeRootPaths(sentFor('up'), [join(root, 'alias')]), [join(root, 'alias/up'), join(root, 'deep/ws/gen')])
})

test('the installed server never resolves an include outside a relative root', async (context) => {
  const { LspStdioClient } = (await import(pathToFileURL(join(lspDist, 'lsp-stdio-client.js')).href)) as {
    LspStdioClient: { spawnServer(path: string): {
      request(method: string, params: unknown): Promise<unknown>
      notify(method: string, params: unknown): void
      stop(): void
    } }
  }
  const root = workspace(context)
  const text = '{{ out.crv }}\n\n{{ book/in.crv }}\n'
  for (const [name, source] of Object.entries({ 'main.crv': text, 'out.crv': 'Out.\n' })) writeFileSync(join(root, name), source)
  const client = LspStdioClient.spawnServer(join(lspDist, 'server.js'))
  context.after(() => client.stop())
  const payload = () => enforcedIncludes(settings, sentFor('book'), [root]).payload
  const uri = pathToFileURL(join(root, 'main.crv')).href
  await client.request('initialize', {
    processId: null, capabilities: {}, initializationOptions: payload(),
    workspaceFolders: [{ uri: pathToFileURL(root).href, name: 'root' }],
  })
  client.notify('initialized', {})
  client.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'carve', version: 1, text } })
  const resolves = async (line: number) => {
    const found = await client.request('textDocument/definition', { textDocument: { uri }, position: { line, character: 5 } })
    return Array.isArray(found) ? found.length > 0 : Boolean(found)
  }
  const send = () => client.notify('workspace/didChangeConfiguration', { settings: payload() })
  assert.deepEqual([await resolves(0), await resolves(2)], [false, false], 'missing at startup')
  mkdirSync(join(root, 'book'))
  writeFileSync(join(root, 'book/in.crv'), 'In.\n')
  send()
  assert.deepEqual([await resolves(0), await resolves(2)], [false, true], 'created')
  renameSync(join(root, 'book'), join(root, 'gone'))
  send()
  assert.deepEqual([await resolves(0), await resolves(2)], [false, false], 'renamed')
})
