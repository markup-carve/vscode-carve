/**
 * Tokens the engine reads as syntax and that carry their own scope, and text it
 * reads as text and that carries none. Each case names the source, a token of it
 * and the scope on that token, or null for text.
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
const wasm = readFileSync(createRequire(import.meta.url).resolve('vscode-oniguruma/release/onig.wasm'))
await oniguruma.loadWASM(wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength))
const registry = new tm.Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
    createOnigString: (text) => new oniguruma.OnigString(text),
  }),
  loadGrammar: async (scope) => scope === 'source.carve'
    ? tm.parseRawGrammar(readFileSync(join(root, 'syntaxes/carve.tmLanguage.json'), 'utf8'), 'carve.json') : null,
})
const grammar = await registry.loadGrammar('source.carve')

function tokens(source) {
  let state = tm.INITIAL
  return source.split('\n').flatMap((line) => {
    const result = grammar.tokenizeLine(line, state)
    state = result.ruleStack
    return result.tokens.map((token) => ({ text: line.slice(token.startIndex, token.endIndex), scopes: token.scopes }))
  })
}

/** Every token that is `text`, spaces aside, carries `scope`; for null no token of it carries more than `source.carve`. */
function check(source, text, scope) {
  const all = tokens(source)
  const shown = JSON.stringify(all.map((token) => [token.text, token.scopes.slice(1).join(' ')]))
  if (scope === null) {
    const holder = all.filter((token) => token.text.includes(text))
    assert.ok(holder.length && holder.every((token) => token.scopes.length === 1), `${text}: ${shown}`)
    return
  }
  const hits = all.filter((token) => token.text.trim() === text.trim() && token.text.length)
  assert.ok(hits.length && hits.every((token) => token.scopes.includes(scope)), `${text} as ${scope}: ${shown}`)
}

const BEGIN = 'punctuation.definition.attributes.begin.carve'
const CLASS = 'entity.other.attribute-name.class.carve'
const PIPE = 'punctuation.separator.table.carve'
const BOX = 'punctuation.definition.checkbox.carve'
const state = (name) => `constant.language.checkbox.${name}.carve`
const TERM = 'entity.name.tag.definition.term.carve'
const TITLE = 'string.quoted.double.link-title.carve'
const LINK = (side) => `punctuation.definition.link.${side}.carve`

const GROUPS = {
  'a table row with attributes behind the last pipe': [
    ['| a | b | {.row}', '|', PIPE],
    ['| a | b | {.row}', '{', BEGIN],
    ['| a | b |{.row}', '.row', CLASS],
    ['| a | b | {.row}{#i} %% c', '|', PIPE],
    ['> | a | b | {.row}', '.row', CLASS],
    ['- | a | b | {.row}', '.row', CLASS],
    ['| a | b | {.row}\n^ Cap', 'Cap', 'string.unquoted.caption.carve'],
    ['| a | {.3d}', '.3d', CLASS],
    ['| a | {.row} x', '{.row}', null],
    ['| a | {not valid!}\n^ c', '{not valid!}', null], ['| a | {not valid!}\n^ c', '^ c', null],
    ['| a |\n+ x | y |', '|', PIPE],
    ['|= x |=< |', '<', 'keyword.operator.table.colspan.carve'],
  ],
  'a task box': [
    ['- [ ] a', '[', BOX], ['- [x] a', 'x', state('done')], ['- [/] a', '/', state('progress')], ['- [!] a', '!', state('blocked')],
    ['- [>] a', '>', state('deferred')], ['- [?] a', '?', state('uncertain')],
    ['-{.c} [x] b', 'x', state('done')], ['- a\n-{.c} [x] b', 'x', state('done')],
    ['1. [x] a', 'x', state('done')], ['2.{.c} [x] a', 'x', state('done')], ['> 1. [x] a', 'x', state('done')],
    ['- - [x] a', 'x', state('done')],
    // The box stands one space behind the marker (C2-B-046).
    ['1.  [x] a', '[x]', null], ['-  [x] a', '[x]', null],
    ['[x] a', '[x] a', null],
  ],
  'attributes on a list marker': [
    ['- a\n-{.c} b', '-', 'punctuation.definition.list.begin.carve'],
    ['1. a\n2.{.c} b', '2.', 'punctuation.definition.list.begin.carve'],
    ['-{} b', '-{} b', null],
  ],
  'a definition term': [
    [':: Term *b*\n:  D', 'Term ', TERM],
    [':: Term\n   more\n:  D', '   more', TERM],
    [':: Term\n%% c\n:  D', ':', 'markup.list.definition.carve'],
    [':: Term\n# Head', 'Head', 'entity.name.section.carve'],
    [':: Term\n:  D', 'D', null],
  ],
  'the tail of a reference definition': [
    ['[r]: /u "Title"', '"Title"', TITLE],
    ['[r]: /u "Title" {.c}', '.c', CLASS],
    ['[r]: /u {.c}', '{', BEGIN],
    ['[r]: /u\n  "Title"', '"Title"', TITLE],
    ['[r]: /u\n  "Title"\n  {.c}', '.c', CLASS],
    ['[r]: /u {#a .3d}\n# H', '.3d', CLASS], ['[r]: /u {#a .3d}\n# H', 'H', 'entity.name.section.carve'],
  ],
  'the brackets and the title of a link and an image': [
    ['[a](u "T")', '"T"', TITLE], ['[a][r]', '[', LINK('begin')], ['[a][r]', ']', LINK('end')],
    ['![a](u "T")', '"T"', 'string.quoted.double.image-title.carve'],
    ['![a](u)', '](', 'punctuation.definition.image.end.carve'],
    ['![a](u)', ')', 'punctuation.definition.metadata.end.carve'],
    ['![a][r]', '[', LINK('begin')],
  ],
  'a brace block that belongs to nothing': [
    ['a {#b .c}', '#b', null], ['a {#b}', '#b', null], ['[a]{.c}', '.c', CLASS],
    ['a #b', 'b', 'constant.other.symbol.tag.carve'],
  ],
  'an escaped space': [['a\\ b', '\\ ', 'constant.character.escape.carve']],
}

for (const [name, cases] of Object.entries(GROUPS)) {
  test(name, () => {
    for (const [source, text, scope] of cases) check(source, text, scope)
  })
}

test('a brace block in a heading is text', () => {
  const list = tokens('# Head {#id}')
  assert.ok(!list.some((token) => token.scopes.some((scope) => /\.tag\.|attribute/.test(scope))), JSON.stringify(list))
})

test('long lines of the new patterns tokenize in linear time', () => {
  const time = (line) => {
    const start = performance.now()
    grammar.tokenizeLine(line, tm.INITIAL)
    return performance.now() - start
  }
  const shapes = {
    'unclosed cell attributes': (n) => '|' + '|{a'.repeat(n),
    'quotes in cell attributes': (n) => '|' + '|{a"'.repeat(n),
    'row attributes': (n) => '| a | {' + '.a '.repeat(n) + '}',
    'include options with a tail': (n) => '{{ a.crv' + ' @a:1'.repeat(n) + ' x',
    'include openers': (n) => '{{ a '.repeat(n),
    'open brace blocks': (n) => 'a ' + '{a=" '.repeat(n),
    'reference title': (n) => '[r]: /u "' + 'a'.repeat(n),
    'marker attributes': (n) => '-{' + ' .a'.repeat(n),
  }
  for (const [name, line] of Object.entries(shapes)) {
    time(line(500))
    // Quadratic growth is a factor of 16 here; a busy machine only adds time, so the best run counts.
    let small = Infinity
    let large = Infinity
    for (let run = 0; run < 8 && !(run > 1 && large < 10 * small + 20); run++) {
      small = Math.min(small, time(line(2000)))
      large = Math.min(large, time(line(8000)))
    }
    assert.ok(large < 10 * small + 20, `${name}: ${small.toFixed(1)} ms, then ${large.toFixed(1)} ms`)
  }
})
