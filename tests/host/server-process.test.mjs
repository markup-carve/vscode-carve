// At most one language server process runs at a time, whatever state the one being replaced is in.
import { afterEach, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { ChildProcess } from 'node:child_process'
import { activateExtension, clientMessages, commands, exits, host, isAlive, plan, starts } from './server-process-host.mjs'

// The client leaves two rejections unhandled when a server crashes while it starts. VS Code logs them, the test runner fails.
const fromCrash = /^(Pending response rejected since connection got disposed|Client is not running and can't be stopped)/
before(() => {
  const runner = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  process.on('unhandledRejection', (error, promise) => {
    if (starts().some(({ mode }) => mode === 'crash') && fromCrash.test(error?.message)) return
    for (const listener of runner) listener(error, promise)
  })
})

const restart = () => commands.executeCommand('carve.restartLanguageServer')
const alive = () => starts().filter(({ pid }) => isAlive(pid)).map(({ mode }) => mode)
const summary = () => starts().map(({ mode, beside }) => [mode, beside])

async function started(count) {
  const deadline = Date.now() + 30_000
  while (starts().length < count) {
    assert.ok(Date.now() < deadline, `server ${count} did not start`)
    await new Promise((done) => setTimeout(done, 5))
  }
}
async function crash() {
  process.kill(starts().at(-1).pid, 'SIGKILL')
  await started(starts().length + 1)
}

afterEach(async () => {
  host.settings['carve.lsp.enabled'] = false
  // Not left to the restart under test alone: a hung server that it misses would run on after the tests.
  const limit = setTimeout(() => {
    for (const { pid } of starts()) if (isAlive(pid)) process.kill(pid, 'SIGKILL')
  }, 30_000)
  await restart()
  clearTimeout(limit)
  const left = starts().filter(({ pid }) => isAlive(pid))
  for (const { pid } of left) process.kill(pid, 'SIGKILL')
  assert.deepEqual(left, [])
})

test('a restart after two crashes in a row replaces the server the client brought back', { timeout: 60_000 }, async () => {
  plan('ok', 'crash', 'slow')
  await restart()
  await crash()
  await started(3)
  await restart()
  assert.deepEqual(summary(), [['ok', 0], ['crash', 0], ['slow', 0], ['ok', 0]])
  assert.deepEqual(alive(), ['ok'])
})

test('a server that answers the stop request ends by itself', { timeout: 60_000 }, async (t) => {
  plan('ok')
  await restart()
  // The extension kills a server that takes long to exit, so its clock stands still until this one has.
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const [{ pid }] = starts()
  const deadline = Date.now() + 30_000
  let done = false
  const again = restart().finally(() => { done = true })
  while (!done && Date.now() < deadline) {
    await new Promise((next) => setImmediate(next))
    if (!isAlive(pid)) t.mock.timers.tick(10)
  }
  t.mock.timers.reset()
  assert.ok(done, 'the server did not end')
  await again
  assert.deepEqual(exits(), [starts()[0].pid])
})

test('a server that hangs on the stop request is gone before the next one starts', { timeout: 60_000 }, async () => {
  plan('hang')
  await restart()
  await restart()
  assert.deepEqual(summary(), [['hang', 0], ['ok', 0]])
  assert.deepEqual(alive(), ['ok'])
})

test('a server that cannot be killed keeps the next one from starting until it is gone', { timeout: 60_000 }, async (t) => {
  plan('hang')
  await restart()
  host.messages.length = 0
  // Node reports a refused signal as an `error` event and returns false.
  const kill = t.mock.method(ChildProcess.prototype, 'kill', function () {
    this.emit('error', Object.assign(new Error('kill EPERM'), { code: 'EPERM' }))
    return false
  })
  await restart()
  assert.deepEqual(summary(), [['hang', 0]])
  const reports = host.messages.filter(({ severity }) => severity === 'error')
  assert.equal(reports.length, 1)
  assert.match(reports[0].text, /language server could not be stopped.*kill EPERM/)
  await restart()
  assert.deepEqual(summary(), [['hang', 0]], 'a further restart still waits for the old server')
  kill.mock.restore()
  await restart()
  assert.deepEqual(summary(), [['hang', 0], ['ok', 0]])
  assert.deepEqual(alive(), ['ok'])
})

test('a server that hangs while it starts is replaced', { timeout: 60_000 }, async () => {
  plan('mute')
  const first = restart()
  await started(1)
  await Promise.all([first, restart()])
  assert.deepEqual(summary(), [['mute', 0], ['ok', 0]])
  assert.deepEqual(alive(), ['ok'])
  assert.deepEqual(clientMessages, [], 'a replaced server shows no error')
})

test('a server that hangs while it comes back after a crash is replaced', { timeout: 60_000 }, async () => {
  plan('ok', 'mute')
  await restart()
  await crash()
  await restart()
  assert.deepEqual(summary(), [['ok', 0], ['mute', 0], ['ok', 0]])
  assert.deepEqual(alive(), ['ok'])
})

test('activation succeeds when a restart replaces a first server that hangs', { timeout: 60_000 }, async () => {
  plan('mute')
  const activation = activateExtension()
  await started(1)
  await restart()
  await activation
  assert.deepEqual(summary(), [['mute', 0], ['ok', 0]])
})

test('a server that crashes while a restart waits for its start shows no error', { timeout: 60_000 }, async () => {
  plan('mute')
  const first = restart()
  await started(1)
  const second = restart()
  await new Promise((done) => setTimeout(done, 100))
  process.kill(starts()[0].pid, 'SIGKILL')
  await Promise.all([first, second])
  assert.deepEqual(summary(), [['mute', 0], ['ok', 0]])
  assert.deepEqual(clientMessages, [])
})
