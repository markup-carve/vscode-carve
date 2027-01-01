// `npm audit` needs the network, so it is no gate. This keeps the lock file at the fixed versions.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { packages } = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'))

/** Package -> the first affected version and the first fixed one. */
const affected = {
  '@azure/msal-node': ['5.0.0', '7.1.0'],
  'cross-spawn': ['7.0.0', '7.1.1'],
  'css-what': ['2.0.0', '8.1.0'],
  dompurify: ['0.0.0', '3.5.0'],
  domutils: ['1.0.0', '4.0.3'],
  'es-toolkit': ['1.26.0', '1.53.1'],
  'fast-uri': ['3.0.0', '3.1.9'],
  glob: ['9.0.0', '15.0.14'],
  'js-yaml': ['4.0.0', '4.3.3'],
  'markdown-it': ['0.0.0', '14.3.3'],
  minimatch: ['7.0.0', '11.0.8'],
  parse5: ['7.0.0', '8.1.1'],
  qs: ['2.2.5', '6.16.1'],
  undici: ['7.0.0', '7.30.1'],
}

const below = (a, b) => {
  const [x, y] = [a, b].map((version) => version.split('-')[0].split('.').map(Number))
  const at = x.findIndex((part, i) => part !== y[i])
  // 1.2.0-rc.1 comes before 1.2.0.
  return at === -1 ? a.includes('-') && !b.includes('-') : x[at] < y[at]
}

test('versions compare by their numbers, a prerelease before its release', () => {
  const pairs = [['1.9.0', '1.10.0'], ['0.18.2-rc.1', '0.18.2'], ['0.18.1', '0.18.2-rc.1']]
  for (const [a, b] of pairs) assert.deepEqual([below(a, b), below(b, a), below(a, a)], [true, false, false])
})

for (const [name, [first, fixed]] of Object.entries(affected)) {
  test(`no installed ${name} is in the affected range`, () => {
    const found = Object.entries(packages)
      .filter(([path]) => path.endsWith(`node_modules/${name}`))
      .filter(([, { version }]) => !below(version, first) && below(version, fixed))
      .map(([path, { version }]) => `${path}@${version}`)
    assert.deepEqual(found, [])
  })
}

// Mermaid brings a KaTeX of its own, which only a Mermaid release can move.
test('the KaTeX that ships in the extension is not in the affected range', () => {
  assert.equal(below(packages['node_modules/katex'].version, '0.18.2'), false)
})
