import assert from 'node:assert/strict'
import test from 'node:test'
import { assertLinearGrowth } from './growth.test.helper.js'

test('the growth check tells quadratic from linear work, whatever the speed of the machine', (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  for (const factor of [1, 100]) {
    assertLinearGrowth((n) => { now += n * factor / 100 }, 8000)
    assert.throws(() => assertLinearGrowth((n) => { now += n * n * factor / 100_000 }, 8000), /ms for 8000/)
  }
})
