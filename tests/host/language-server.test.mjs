import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { commands, fire, host } from './extension-host.mjs'
import { servers } from './language-client-stub.mjs'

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
