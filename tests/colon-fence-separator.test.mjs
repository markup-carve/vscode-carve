/**
 * A COLON FENCE'S MARKER SEPARATOR IS A RUN OF SPACES, with one exception.
 *
 * Before a sigil, a quoted title or a `[label]` the separator is one or more
 * spaces, never a tab and never nothing: `:::|`, `:::>`, `:::"T"`, `:::[l]`
 * and every tab-separated form are paragraph text (C2-B-119, corpus 254).
 *
 * The exception is a NAME. Carve 0.2 lets it stand glued to the run, so
 *
 *     :::note
 *     x
 *     :::
 *
 * opens the same admonition as `::: note` (C2-B-119, markup-carve/carve#7271).
 * A glued name has no "further words" reading: `:::note x` and
 * `:::note\t"T"` are text, while their spaced forms open a div.
 *
 * WHAT A NAME BUYS. Once the name is read with a space separator, the metadata
 * behind it no longer decides whether a container opens. Corpus 255 moved with
 * carve 1acc54c: `::: note<TAB>"Title"` and `::: note "Title"<TAB>[First]`
 * used to render as one paragraph and now render as an admonition aside, the
 * unreadable metadata simply dropped (corpus 537 states the rule). Both are
 * openers in the table below for that reason, and the grammar reaches them
 * through a second branch in `#divs` that scopes the fence and the name and
 * leaves the discarded tail alone.
 *
 * `::: >` is in the table because it is why the file exists - the fenced block
 * quote (markup-carve/carve#1718) reaches the div rule like `::: |` does, and
 * its separator is the same run.
 *
 * WHY THESE ARE ASSERTIONS AND NOT SNAPSHOTS, as the two marker-line files
 * beside this one already argue: a snapshot is self-consistency with a golden
 * this repository generated from this grammar, so green means the grammar did
 * not CHANGE, never that it is right. The `:::<TAB>figure` line in
 * `tests/fixtures/composite-figures.crv` had a snapshot, and it was committed
 * pinning the opener reading.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vsctm from 'vscode-textmate'
import oniguruma from 'vscode-oniguruma'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')

await oniguruma.loadWASM(
  readFileSync(resolve(root, 'node_modules/vscode-oniguruma/release/onig.wasm')).buffer,
)

const registry = new vsctm.Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (sources) => new oniguruma.OnigScanner(sources),
    createOnigString: (str) => new oniguruma.OnigString(str),
  }),
  loadGrammar: async () =>
    vsctm.parseRawGrammar(
      readFileSync(resolve(root, 'syntaxes/carve.tmLanguage.json'), 'utf8'),
      'carve.tmLanguage.json',
    ),
})

const grammar = await registry.loadGrammar('source.carve')

/**
 * Whether the OPENER line of `src` is scoped as a container opener.
 *
 * The first fence token, not any: a bare closing `:::` is a legitimate opener
 * shape too, so asking about any fence token answers yes for a document whose
 * opener matched nothing at all.
 *
 * @param {string} src - the Carve document.
 * @returns {boolean} whether the first `:::` run carries the div punctuation scope.
 */
function opensAContainer(src) {
  let state = vsctm.INITIAL
  for (const line of src.split('\n')) {
    const result = grammar.tokenizeLine(line, state)
    state = result.ruleStack
    for (const token of result.tokens) {
      const text = line.substring(token.startIndex, token.endIndex)
      if (!text.includes(':::')) continue

      // Either container punctuation: a bare `::: figure` is claimed by the
      // composite-figure rule ahead of the div rule and carries its own scope.
      return token.scopes.some(
        (scope) =>
          scope.includes('punctuation.definition.div') ||
          scope.includes('punctuation.definition.figure'),
      )
    }
  }

  return false
}

/** `[opener line, whether the engines open a container for it]`. */
const OPENERS = [
  ['::: >', true],
  [':::  >', true],
  [':::>', false],
  [':::\t>', false],
  [':::\t >', false],
  ['::: \t>', false],
  ['::: |', true],
  [':::|', false],
  [':::\t|', false],
  ['::: note', true],
  [':::note', true],
  [':::note-2_b', true],
  [':::note "T"', true],
  [':::note "T" [l]', true],
  [':::note [l]', true],
  [':::note x', false],
  [':::note\t"T"', false],
  [':::note!', false],
  ['- :::note', true],
  ['> :::note', true],
  [':::\tnote', false],
  ['::: figure', true],
  [':::\tfigure', false],
  ['::: [l]', true],
  [':::[l]', false],
  [':::"T"', false],
  [':::\t[l]', false],
  ['::: note "T"', true],
  ['::: note\t"T"', true],
  ['::: note "T" [l]', true],
  ['::: note "T"\t[l]', true],
]

for (const [opener, opens] of OPENERS) {
  test(`${JSON.stringify(opener)} ${opens ? 'opens a container' : 'stays paragraph text'}`, () => {
    assert.equal(opensAContainer(`${opener}\nx\n:::\n`), opens)
  })
}

test('this file is in the grammar test command', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
  assert.ok(
    pkg.scripts['test:grammar'].includes('tests/colon-fence-separator.test.mjs'),
    'package.json "test:grammar" does not run this file, so it proves nothing in CI',
  )
})
