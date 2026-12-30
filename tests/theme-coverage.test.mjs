/**
 * Every marker has a color in Carve Light and Carve Dark. The themes take their
 * rules from carve-grammars, whose scope names differ from this grammar's in
 * places, so a renamed or new scope loses its color without any other failure.
 */
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import oniguruma from 'vscode-oniguruma'
import tm from 'vscode-textmate'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const json = (path) => JSON.parse(readFileSync(join(root, path), 'utf8'))
const wasm = readFileSync(createRequire(import.meta.url).resolve('vscode-oniguruma/release/onig.wasm'))
await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength))

const themes = await Promise.all(['light', 'dark'].map(async (name) => {
  const theme = json(`themes/carve-${name}-color-theme.json`)
  const registry = new tm.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
      createOnigString: (text) => new oniguruma.OnigString(text),
    }),
    loadGrammar: async (scope) => scope === 'source.carve'
      ? tm.parseRawGrammar(readFileSync(join(root, 'syntaxes/carve.tmLanguage.json'), 'utf8'), 'carve.json') : null,
  })
  registry.setTheme({ settings: [
    { settings: { foreground: theme.colors['editor.foreground'], background: theme.colors['editor.background'] } },
    ...theme.tokenColors,
  ] })
  return { name, theme, grammar: await registry.loadGrammar('source.carve') }
}))

const DEFAULT_FOREGROUND = 1
const NOT_SET = 0

/** Tokens with their scopes and whether the theme gives them a color or a font style. */
function tokens(grammar, source) {
  const out = []
  let state = tm.INITIAL
  for (const line of source.split('\n')) {
    const scoped = grammar.tokenizeLine(line, state)
    const colored = grammar.tokenizeLine2(line, state).tokens
    for (const { startIndex, endIndex, scopes } of scoped.tokens) {
      let i = 0
      while (i + 2 < colored.length && colored[i + 2] <= startIndex) i += 2
      const foreground = (colored[i + 1] >>> 15) & 0x1ff
      const fontStyle = (colored[i + 1] >>> 11) & 0xf
      const text = line.slice(startIndex, endIndex)
      if (text.trim()) {
        out.push({ text, scopes, color: foreground !== DEFAULT_FOREGROUND && foreground !== NOT_SET, styled: fontStyle !== 0 })
      }
    }
    state = scoped.ruleStack
  }
  return out
}

// [source, the pieces that must have a color of their own]
const CONSTRUCTS = [
  ['# Head', ['#']],
  ['=== Head', ['===']],
  ['- a', ['-']],
  ['* a', ['*']],
  ['1. a', ['1.']],
  ['a) a', ['a)']],
  ['-{.c #i k=v} a', ['-', '{', '.c', '#i', 'k', '=', 'v', '}']],
  ['- a\n-{.c} [ ] b', ['-', '{', '.c', '}', '[', ']']],
  ['- [x] a', ['-', '[', 'x', ']']],
  ['1. [>] a', ['1.', '[', '>', ']']],
  [':: Term\n:  Text', ['::', 'Term', ':']],
  ['> quote\n^ by', ['>', '^']],
  ['::: note "Title" {.c}\nx\n:::', [':::', 'note', 'Title', '{', '.c', '}']],
  ['::: note [label]\nx\n:::', ['label']],
  ['::: figure\nx\n:::', [':::', 'figure']],
  ['```js {.c}\nx\n```', ['```', 'js', '{', '.c', '}']],
  ['```=html\n<b>\n```', ['```', 'html']],
  ['| a | b | {.row}\n^ Cap', ['|', '{', '.row', '}', '^', 'Cap']],
  ['|= a |={>} b |\n| c | < |\n| d | ^ |', ['|=', '|', '>', '<', '^']],
  ['| a |\n+ | b |', ['+', '|']],
  ['{.c #i k="v"}\nx', ['{', '.c', '#i', 'k', '"v"', '}']],
  ['[text](u "T")', ['[', 'text', ']', '(', 'u', '"T"', ')']],
  ['[text][ref] [text][]', ['[', 'text', ']', 'ref']],
  ['![alt](u "T")', ['![', 'alt', '](', 'u', '"T"', ')']],
  ['![alt][ref]', ['![', 'alt', ']', '[', 'ref']],
  ['[ref]: /u "Title" {.c}', ['ref', '/u', '"Title"', '{', '.c', '}']],
  ['[span]{.c}', ['[', 'span', ']', '{', '.c', '}']],
  ['<https://a.b> </#i>', ['https://a.b']],
  ['a ^[note *b*] [^n]\n\n[^n]: x', ['note ', '^n']],
  ['*[ABBR]: long', ['ABBR']],
  ['$`x^2` and $$`y`', ['$', 'x^2', '$$', 'y']],
  ['*b* /i/ {_u_} {=h=} {~s~} {^p^} {,q,}', ['*', '/', '{_', '_}', '{=', '=}', '{~', '~}', '{^', '^}', '{,', ',}']],
  ['{+a+} {-b-} {# c #}', ['{+', '+}', '{-', '-}']],
  ['`c` `x`{=html}', ['`', 'c', 'x', 'html']],
  ['a [see @doe, p. 3; @x]', ['[', '@doe', ';', ']']],
  [':kbd[x]{.c} @user #tag :smile:', ['kbd', '@', '#', 'smile', '.c']],
  ['{{ a.crv #s @depth:2 }}', ['{{', 'a.crv', '#s', '@depth', '2', '}}']],
  ['a \\* b -- c', ['\\*', '--']],
  ['x %% note\n\n%%%\nc\n%%%', ['%%', '%%%']],
  ['***', ['***']],
  ['---\nt: x\n---', ['---']],
]

/** Whether a piece of the source is colored: some token that is it or holds it. */
const coloredPiece = (list, piece) => list.some((token) => token.color && token.text.includes(piece)) ||
  [...piece].every((char) => list.some((token) => token.color && token.text.includes(char) && piece.includes(token.text.trim())))

for (const { name, theme, grammar } of themes) {
  test(`Carve ${name}: every marker of every construct has a color`, () => {
    const plain = CONSTRUCTS.flatMap(([source, pieces]) => {
      const list = tokens(grammar, source)
      return pieces.filter((piece) => !coloredPiece(list, piece)).map((piece) => `${piece} in ${JSON.stringify(source)}`)
    })
    assert.deepEqual(plain, [])
  })

  test(`Carve ${name}: no scope of the grammar resolves to the default foreground`, () => {
    // The text of a row, a definition, a quote or a citation is prose, and what the engine drops
    // from a div opener is on the div alone: only the marks are colored.
    const prose = /^(?:source|meta)\.|^markup\.(?:table|list|quote|citation|other\.div)/
    const plain = new Set()
    // A fence that closes right above the closer of a Carve fence keeps the rest of the file raw.
    const demo = readFileSync(join(root, 'examples/demo.crv'), 'utf8').replace(/^````carve\n[^]*?^````\n/m, '')
    const sources = [demo,
      ...json('tools/conformance-0.2.json').examples.map((example) => example.input), ...CONSTRUCTS.map(([source]) => source)]
    for (const source of sources) {
      for (const token of tokens(grammar, source)) {
        const leaf = token.scopes.at(-1)
        if (leaf.endsWith('.carve') && !prose.test(leaf) && !token.color && !token.styled) plain.add(`${leaf} on ${token.text}`)
      }
    }
    assert.deepEqual([...plain], [])
  })

  test(`Carve ${name}: the server's coarse token types do not replace these colors`, () => {
    assert.equal(theme.semanticHighlighting, false)
  })
}

test('the marks the server reports as operators have a color in the stock themes', () => {
  // `keyword.operator`, the default for this type, is the plain text color in Light+ and Dark+.
  const { language, scopes } = json('package.json').contributes.semanticTokenScopes[0]
  assert.equal(language, 'carve')
  assert.deepEqual(scopes.operator, ['punctuation.definition.list.begin.markdown', 'keyword.operator'])
})
