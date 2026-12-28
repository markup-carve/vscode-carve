import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { commands, fire, host } from './extension-host.mjs'
import { CloseAction, servers } from './language-client-stub.mjs'

const change = () => fire('configuration', { affectsConfiguration: (section) => section === 'carve.formatter' })
const states = () => servers.made.map((client) => client.state)

beforeEach(async () => {
  host.reset()
  await commands.executeCommand('carve.restartLanguageServer')
  host.settings['carve.lsp.enabled'] = true
  servers.made.length = 0
  await commands.executeCommand('carve.restartLanguageServer')
  assert.deepEqual(states(), ['running'])
})

test('settings changed in quick succession start one server', async () => {
  const changes = [change()]
  for (let i = 0; i < 4; i++) {
    await new Promise((done) => setTimeout(done, 40))
    changes.push(change())
  }
  await Promise.all(changes)
  assert.deepEqual(states(), ['stopped', 'running'])
})

test('a server that does not answer the stop request is still replaced', async () => {
  servers.failStop = true
  await change()
  assert.deepEqual(states(), ['stopped', 'running'])
})

test('a restart is done when the server that replaced it runs', async () => {
  const first = commands.executeCommand('carve.restartLanguageServer')
  await new Promise((done) => setTimeout(done, 40))
  const second = change()
  await first
  assert.deepEqual(states(), ['stopped', 'running'])
  await second
})

test('a server that starts again after a crash is stopped once it runs', async () => {
  const [crashed] = servers.made
  crashed.start()
  await change()
  assert.deepEqual(states(), ['stopped', 'running'])
})

test('a restart that begins while another starts its server is waited for', async () => {
  const first = commands.executeCommand('carve.restartLanguageServer')
  while (servers.made.length < 2) await new Promise((done) => setTimeout(done, 1))
  const second = change()
  await first
  assert.deepEqual(states(), ['stopped', 'stopped', 'running'])
  await second
})

test('only the client in use starts a crashed server again', async () => {
  await change()
  const [old, current] = servers.made
  assert.equal(old.options.errorHandler.closed().action, CloseAction.DoNotRestart)
  assert.equal(current.options.errorHandler.closed().action, CloseAction.Restart)
})
