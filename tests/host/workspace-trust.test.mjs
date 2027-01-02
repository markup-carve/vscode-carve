// Includes read files, so they stay off until the user trusts the workspace, whatever the workspace settings say.
import { after, afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { LspStdioClient } from '../../node_modules/@markup-carve/carve-lsp/dist/lsp-stdio-client.js'
import { commands, fire, host, openDocument, openWorkspace, showDocument, until, workspace } from './extension-host.mjs'
import { servers } from './language-client-stub.mjs'

const MARKER = 'Zanzibarmarker'
const DIRECTIVE = '{{ part.crv }}'
const files = { 'main.crv': `Intro.\n\n${DIRECTIVE}\n\n{{ gone.crv }}\n`, 'part.crv': `${MARKER} body.\n` }
const serverPath = fileURLToPath(new URL('../../node_modules/@markup-carve/carve-lsp/dist/server.js', import.meta.url))
// The stand-in programs are shell scripts.
const shell = process.platform !== 'win32'
const { properties } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).contributes.configuration

const tools = mkdtempSync(join(tmpdir(), 'carve-trust-tools-'))
const { PATH } = process.env
/** Stands in for a program: the output file gets the arguments and the text of the input. */
function tool(name, script) {
  const path = join(tools, name)
  writeFileSync(`${path}.cjs`, `const fs = require('node:fs')\n${script}\n`)
  writeFileSync(path, `#!/bin/sh\nexec '${process.execPath.replaceAll("'", "'\\''")}' "$0.cjs" "$@"\n`)
  chmodSync(path, 0o755)
  return path
}
const browser = tool('browser', `
const output = process.argv.find((arg) => arg.startsWith('--print-to-pdf=')).slice(15)
fs.writeFileSync(output, fs.readFileSync(new URL(process.argv.at(-1)), 'utf8'))`)
// Like carve-pdf's crv2pdf, which resolves includes unless it gets --no-includes.
const crv2pdf = tool('crv2pdf-stub', `
const path = require('node:path')
const [input, output, ...flags] = process.argv.slice(2)
const source = fs.readFileSync(input, 'utf8')
fs.writeFileSync(output, flags.includes('--no-includes') ? source : source.replace('${DIRECTIVE}', () => fs.readFileSync(path.join(path.dirname(input), 'part.crv'), 'utf8')))`)

// Keeps a crv2pdf installed on this machine out of the browser cases.
beforeEach(() => { process.env.PATH = tools })
afterEach(async () => {
  process.env.PATH = PATH
  workspace.isTrusted = true
  host.panel?.dispose()
  host.reset()
  host.clipboard = undefined
  await commands.executeCommand('carve.restartLanguageServer')
})
after(() => rmSync(tools, { recursive: true, force: true }))

let workspaceSettings = {}
/** VS Code drops the workspace value of a setting declared `restricted` until the workspace is trusted. */
function applySettings() {
  for (const [key, value] of Object.entries(workspaceSettings)) {
    if (workspace.isTrusted || properties[key]?.restricted !== true) host.settings[key] = value
    else delete host.settings[key]
  }
}

const includeRoots = { 'no include root': () => undefined, 'a relative include root': () => '.', 'an absolute include root': (root) => root }
const cases = [true, 'auto', 'on'].flatMap((enabled) => Object.entries(includeRoots).map(([name, rootOf]) => ({ enabled, rootOf, name: `enabled ${JSON.stringify(enabled)} and ${name}` })))

async function open(t, { enabled, rootOf }, trusted) {
  workspace.isTrusted = trusted
  const opened = await openWorkspace(t, files, 'main.crv')
  const includeRoot = rootOf(opened.root)
  workspaceSettings = { 'carve.includes.enabled': enabled, ...(includeRoot === undefined ? {} : { 'carve.includes.includeRoot': includeRoot }) }
  applySettings()
  return opened
}

const body = () => /<main[^>]*>([\s\S]*?)<\/main>/.exec(host.panel?.webview.html ?? '')?.[1] ?? ''
async function previewed() {
  await commands.executeCommand('carve.openPreview')
  await until(() => body().includes('Intro.'), 'the preview')
  return body()
}

/** Runs every export and returns what each one produced; undefined for one that produced nothing. */
async function exported(root) {
  const outputs = {}
  for (const [command, extension] of [['carve.exportHtml', 'html'], ['carve.exportMarkdown', 'md'], ...(shell ? [['carve.exportPdf', 'pdf']] : [])]) {
    host.settings['carve.pdf.browserPath'] = browser
    host.saveTarget = join(root, `out.${extension}`)
    await commands.executeCommand(command)
    outputs[command] = readFileSync(host.saveTarget, 'utf8')
  }
  await commands.executeCommand('carve.copyFlattened')
  outputs['carve.copyFlattened'] = host.clipboard
  const before = new Set(readdirSync(root))
  await commands.executeCommand('carve.exportFlattened')
  const flattened = readdirSync(root).find((name) => !before.has(name))
  outputs['carve.exportFlattened'] = flattened && readFileSync(join(root, flattened), 'utf8')
  await commands.executeCommand('carve.exportBundle')
  const child = join(root, 'main.bundle', 'part.crv')
  outputs['carve.exportBundle'] = existsSync(child) ? readFileSync(child, 'utf8') : undefined
  return outputs
}

async function initializeOptions() {
  host.settings['carve.lsp.enabled'] = true
  await commands.executeCommand('carve.restartLanguageServer')
  return servers.made.at(-1).options.initializationOptions()
}

/** What the installed carve-lsp answers when it starts with exactly the options the extension sends. */
async function serverAnswers(t, root, initializationOptions) {
  const client = LspStdioClient.spawnServer(serverPath)
  t.after(() => client.stop())
  const uri = pathToFileURL(join(root, 'main.crv')).href
  await client.request('initialize', {
    processId: null, capabilities: {}, initializationOptions,
    rootUri: pathToFileURL(root).href, workspaceFolders: [{ uri: pathToFileURL(root).href, name: 'workspace' }],
  })
  client.notify('initialized', {})
  client.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'carve', version: 1, text: files['main.crv'] } })
  const at = { textDocument: { uri }, position: { line: 2, character: 5 } }
  const answers = {
    diagnostics: await client.request('textDocument/diagnostic', { textDocument: { uri } }),
    definition: await client.request('textDocument/definition', at),
    hover: await client.request('textDocument/hover', at),
    links: await client.request('textDocument/documentLink', { textDocument: { uri } }),
    completion: await client.request('textDocument/completion', at),
    previewHtml: await client.request('workspace/executeCommand', { command: 'carve.previewHtml', arguments: [uri] }),
  }
  return { ...answers, notifications: client.notifications }
}

for (const setup of cases) {
  test(`untrusted with ${setup.name}: preview and exports leave the directive as written`, async (t) => {
    const { root } = await open(t, setup, false)
    const html = await previewed()
    assert.ok(html.includes(DIRECTIVE), html)
    assert.ok(!host.panel.webview.html.includes(MARKER))
    assert.equal(host.diagnostics.size, 0)
    const outputs = await exported(root)
    for (const command of ['carve.exportHtml', ...(shell ? ['carve.exportPdf'] : [])]) assert.ok(outputs[command].includes(DIRECTIVE), command)
    assert.match(outputs['carve.exportMarkdown'], /part\.crv/)
    for (const [command, output] of Object.entries(outputs)) assert.ok(!output?.includes(MARKER), `${command} holds the included text`)
    for (const command of ['carve.copyFlattened', 'carve.exportFlattened', 'carve.exportBundle']) assert.equal(outputs[command], undefined, command)
    assert.equal(host.messages.filter(({ text }) => text.includes('include resolution is off')).length, 3)
  })

  test(`untrusted with ${setup.name}: the language server starts with includes off and answers nothing about the file`, async (t) => {
    const { root } = await open(t, setup, false)
    const options = await initializeOptions()
    t.diagnostic(`initializationOptions: ${JSON.stringify(options)}`)
    assert.equal(options.workspaceTrusted, false)
    assert.equal(options.carve.includes.enabled, 'auto')
    const answers = await serverAnswers(t, root, options)
    assert.ok(!JSON.stringify(answers).includes(MARKER), JSON.stringify(answers))
    assert.deepEqual(answers.diagnostics.items, [])
    assert.ok(!answers.definition || answers.definition.length === 0, JSON.stringify(answers.definition))
    assert.ok(!JSON.stringify(answers).includes(pathToFileURL(join(root, 'part.crv')).href), 'an answer names the target file')
  })

  test(`trusted with ${setup.name}: the same checks see the included text`, async (t) => {
    const { root } = await open(t, setup, true)
    assert.ok((await previewed()).includes(MARKER))
    for (const [command, output] of Object.entries(await exported(root))) assert.ok(output?.includes(MARKER), `${command} lacks the included text`)
    const options = await initializeOptions()
    t.diagnostic(`initializationOptions: ${JSON.stringify(options)}`)
    assert.equal(options.workspaceTrusted, true)
    const answers = await serverAnswers(t, root, options)
    assert.ok(JSON.stringify(answers.definition).includes('part.crv'), JSON.stringify(answers.definition))
    assert.match(JSON.stringify(answers.diagnostics.items), /gone\.crv/)
  })
}

test('granting trust turns includes on in the open preview and restarts the server with trust', async (t) => {
  await open(t, { enabled: 'on', rootOf: () => '.' }, false)
  assert.equal((await initializeOptions()).workspaceTrusted, false)
  assert.ok(!(await previewed()).includes(MARKER))
  const started = servers.made.length
  workspace.isTrusted = true
  applySettings()
  // VS Code reports the restricted settings that apply from now on.
  await fire('configuration', { affectsConfiguration: (key) => key === 'carve.includes' })
  await until(() => body().includes(MARKER), 'the included text')
  assert.equal(servers.made.length, started + 1)
  assert.deepEqual(servers.made.at(-1).options.initializationOptions(), {
    carve: { includes: { enabled: 'on', includeRoot: '.' }, exportActions: false }, workspaceTrusted: true,
  })
})

for (const [name, enabled, trusted, included] of [
  ['untrusted', 'auto', false, false],
  ['trusted with includes turned off', 'off', true, false],
  ['trusted', 'auto', true, true],
]) {
  test(`${name}: PDF export through crv2pdf ${included ? 'includes the file' : 'leaves the directive as written'}`, { skip: !shell }, async (t) => {
    const { root } = await open(t, { enabled, rootOf: () => undefined }, trusted)
    host.settings['carve.pdf.crv2pdfPath'] = crv2pdf
    host.saveTarget = join(root, 'out.pdf')
    await commands.executeCommand('carve.exportPdf')
    assert.equal(readFileSync(host.saveTarget, 'utf8').includes(MARKER), included)
  })
}

test('PDF export through crv2pdf gets the include root, and a missing include is reported', { skip: !shell }, async (t) => {
  const { root } = await openWorkspace(t, { 'docs/main.crv': '', 'part.crv': 'Part.\n' }, 'docs/main.crv')
  host.settings['carve.pdf.crv2pdfPath'] = tool('crv2pdf-args', `fs.writeFileSync(process.argv[3], JSON.stringify(process.argv.slice(4)))`)
  host.saveTarget = join(root, 'out.pdf')
  await showDocument(openDocument(join(root, 'docs', 'main.crv'), `{{ ../part.crv }}\n\n{{ gone.crv }}\n`))
  await commands.executeCommand('carve.exportPdf')
  assert.deepEqual(JSON.parse(readFileSync(host.saveTarget, 'utf8')), ['--pdf', '--include-root', root])
  const warnings = host.messages.filter(({ severity }) => severity === 'warning').map(({ text }) => text).join('\n')
  assert.match(warnings, /not-found: gone\.crv/)
})

test('PDF export through crv2pdf reports the includes of the saved files', { skip: !shell }, async (t) => {
  const { root } = await openWorkspace(t, { 'main.crv': '{{ part.crv }}\n', 'part.crv': '{{ gone.crv }}\n' }, 'main.crv')
  host.settings['carve.pdf.crv2pdfPath'] = crv2pdf
  host.saveTarget = join(root, 'out.pdf')
  openDocument(join(root, 'part.crv'), 'Not saved yet.\n')
  await commands.executeCommand('carve.exportPdf')
  assert.match(host.messages.map(({ text }) => text).join('\n'), /not-found: gone\.crv/)
})

test('PDF export through crv2pdf checks the includes beside the file a link leads to', { skip: !shell }, async (t) => {
  const { root } = await openWorkspace(t, { 'real/main.crv': '{{ part.crv }}\n', 'real/part.crv': '', 'secret.crv': 'Text.\n' }, 'real/main.crv')
  writeFileSync(join(root, 'real', 'part.crv'), `{{ ${join(root, 'secret.crv')} }}\n`)
  symlinkSync(join(root, 'real', 'main.crv'), join(root, 'main.crv'))
  host.settings['carve.pdf.crv2pdfPath'] = crv2pdf
  host.saveTarget = join(root, 'out.pdf')
  await showDocument(openDocument(join(root, 'main.crv'), '{{ part.crv }}\n'))
  await commands.executeCommand('carve.exportPdf')
  assert.equal(existsSync(host.saveTarget), false)
  assert.match(host.messages.map(({ text }) => text).join('\n'), /carve\.includes\.allowAbsolute is off/)
})

for (const allowed of [false, true]) {
  test(`PDF export through crv2pdf ${allowed ? 'reads' : 'stops at'} an absolute include with allowAbsolute ${allowed ? 'on' : 'off'}`, { skip: !shell }, async (t) => {
    const { root } = await openWorkspace(t, { 'docs/main.crv': '', 'part.crv': 'Part.\n' }, 'docs/main.crv')
    host.settings['carve.includes.allowAbsolute'] = allowed
    host.settings['carve.pdf.crv2pdfPath'] = crv2pdf
    host.saveTarget = join(root, 'out.pdf')
    await showDocument(openDocument(join(root, 'docs', 'main.crv'), `{{ ${join(root, 'part.crv')} }}\n\n{{ /gone/away.crv }}\n`))
    await commands.executeCommand('carve.exportPdf')
    assert.equal(existsSync(host.saveTarget), allowed)
    assert.equal(host.messages.some(({ severity, text }) => severity === 'error' && /carve\.includes\.allowAbsolute is off/.test(text)), !allowed)
  })
}
