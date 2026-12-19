/**
 * Code fence and div openers take a trailing attribute block (C2-B-254, Carve 0.2.3).
 *
 * ```` ```js {.x} ```` used to open no fence, so its closer opened a fence that ran
 * to the end of the document. An opener now ends in an optional run of glued
 * attribute blocks, scoped as attributes, or in further words, which do not stop
 * the fence from opening (C2-B-122). `::: {.warning}` opens a plain div and
 * `::: figure {#f}` a figure group (C2-B-119, C2-B-255).
 *
 * The sweep checks every opener shape in every host: the opener opens, the
 * closer closes, and the paragraph after it is no code.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vsctm from 'vscode-textmate'
import oniguruma from 'vscode-oniguruma'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

await oniguruma.loadWASM(
  readFileSync(resolve(root, 'node_modules/vscode-oniguruma/release/onig.wasm')).buffer,
)

const registry = new vsctm.Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (sources) => new oniguruma.OnigScanner(sources),
    createOnigString: (str) => new oniguruma.OnigString(str),
  }),
  loadGrammar: async (scope) =>
    scope === 'source.carve'
      ? vsctm.parseRawGrammar(
          readFileSync(resolve(root, 'syntaxes/carve.tmLanguage.json'), 'utf8'),
          'carve.tmLanguage.json',
        )
      : null,
})

const grammar = await registry.loadGrammar('source.carve')

function tokenize(src) {
  let state = vsctm.INITIAL
  return src.split('\n').map((line) => {
    const { tokens, ruleStack } = grammar.tokenizeLine(line, state)
    state = ruleStack
    return tokens.map((t) => ({ text: line.slice(t.startIndex, t.endIndex), scopes: t.scopes }))
  })
}

const has = (token, scope) => token.scopes.some((s) => s.startsWith(scope))
const lineHas = (line, scope) => line.some((t) => has(t, scope))

/** Asserts the fence opens on `open`, closes on `close`, and line `after` is prose. */
function assertFence(src, { open, close, after, attributes }) {
  const lines = tokenize(src)
  const label = JSON.stringify(src)
  assert.ok(lineHas(lines[open], 'punctuation.definition.raw.begin'), `opener opens a fence: ${label}`)
  assert.ok(
    lineHas(lines[close], 'punctuation.definition.raw.end') && !lineHas(lines[close], 'punctuation.definition.raw.begin'),
    `closer closes the fence: ${label}`,
  )
  assert.ok(!lineHas(lines[after], 'markup.raw'), `text after the fence is prose: ${label}`)
  assert.ok(lineHas(lines[after], 'markup.bold'), `text after the fence keeps its markup: ${label}`)
  if (attributes !== undefined) {
    const scoped = lines[open].filter((t) => has(t, 'meta.attributes')).map((t) => t.text).join('')
    assert.equal(scoped, attributes, `attribute scope on the opener: ${label}`)
  }
}

const shapes = [
  ['language and attributes', '```js {.x}', '{.x}'],
  ['attributes glued to the language', '```js{.x}', '{.x}'],
  ['attributes alone behind one space', '``` {.python}', '{.python}'],
  ['attributes glued to the run', '```{.x}', '{.x}'],
  ['a run of glued blocks', '```js {#a .b}{k="v}"}', '{#a .b}{k="v}"}'],
  ['title, label and attributes', '```js "Title" [label] {.x}', '{.x}'],
  ['a raw format and attributes, which it does not take', '```=html {.x}', ''],
  ['a raw format and glued attributes, which it does not take', '```=html{.x}', ''],
  ['attributes behind two spaces and no part, which are further words', '```  {.x}', ''],
  ['attributes behind a tab, which are further words', '```js\t{.x}', ''],
  ['a block with a bare key that starts with an underscore', '```js {.x}{_a}', ''],
  ['a tab inside the block', '```js {#a\t.x}', ''],
  ['two spaces before the language, which make it further words', '```  js {.x}', ''],
  ['a tab before the title, which makes it further words', '```js\t"T" {.x}', ''],
  ['a spaced raw format', '``` =html {.x}', ''],
  ['a raw format and a title', '```=html "T" {.x}', ''],
  ['a raw format, a title and a label', '```=html "T" [L] {.x}', ''],
  ['attributes behind two spaces after the language', '```js  {.x}', '{.x}'],
  ['attributes glued to the title', '```js "T"{.x}', '{.x}'],
  ['an opening brace inside an unquoted value', '```js {title=a{b .ok}', '{title=a{b .ok}'],
  ['an escaped quote in the title', '```js "say \\"hi\\"" {.x}', '{.x}'],
  ['blocks that are not glued are further words', '```js {.x} {.y}', ''],
  ['further words', '```js title', ''],
  ['further words before attributes', '```js foo {.x}', ''],
  ['a longer run', '````js {.x}', '{.x}'],
  ['a character outside the language word, which starts further words', '```js~ {.x}', ''],
  ['a brace outside the language word', '```js} {.x}', ''],
  ['a non-ASCII letter, which ends the language word', '```jsé {.x}', ''],
  ['a title glued to the language, which is further words', '```js"Title" {.x}', ''],
  ['a title behind two spaces and no language', '```  "Title" {.x}', ''],
  ['a label before the title, which makes the title further words', '```js [label] "Title" {.x}', ''],
]

for (const [name, opener, attributes] of shapes) {
  test(`a fence opener with ${name} opens and closes`, () => {
    const run = opener.match(/^`+/)[0]
    assertFence(`${opener}\nlet a = *b*\n${run}\n\nafter *em*`, { open: 0, close: 2, after: 4, attributes })
  })
}

test('a language behind two spaces is no language', () => {
  const [opener] = tokenize('```  js {.x}\ncode\n```')
  assert.ok(!opener.some((t) => has(t, 'entity.name.type.language')))
})

test('an unquoted value runs to a space or tab, not to a no-break space (C2-I-032)', () => {
  const [opener] = tokenize('```js {title=a\u00a0.foo}\nx\n```')
  const value = opener.find((t) => has(t, 'string.unquoted.attribute'))
  assert.equal(value?.text, 'a\u00a0.foo')
  assert.ok(!opener.some((t) => has(t, 'entity.other.attribute-name.class')))
})

test('a raw format takes no title and no label (C2-B-122)', () => {
  const [opener] = tokenize('```=html "T" [L]\n<b>x</b>\n```')
  assert.ok(!opener.some((t) => has(t, 'string.quoted.double') || has(t, 'entity.name.label')))
})

test('an opener whose language only starts a known language keeps the longer word', () => {
  const [opener] = tokenize('```jsx {.x}\ncode\n```')
  const language = opener.find((t) => has(t, 'entity.name.type.language'))
  assert.equal(language?.text, 'jsx')
})

test('a fence with attributes behind a list marker, in a quote and in an item body', () => {
  assertFence('- ```py {.x}\n  q *e*\n  ```\n\nafter *em*', { open: 0, close: 2, after: 4, attributes: '{.x}' })
  assertFence('> ```js {.x}\n> q *e*\n> ```\n\nafter *em*', { open: 0, close: 2, after: 4, attributes: '{.x}' })
  assertFence('- item\n\n  ```js {.x}\n  q *e*\n  ```\n\nafter *em*', { open: 2, close: 4, after: 6, attributes: '{.x}' })
})

test('a fence with attributes inside a colon container closes before the container does', () => {
  for (const colons of [':::', '::::', ':::::', '::::::']) {
    const src = `${colons} note\n\`\`\`js {.x}\nq\n\`\`\`\nstill *in*\n${colons}\n\nafter *em*`
    const lines = tokenize(src)
    assert.ok(lineHas(lines[3], 'punctuation.definition.raw.end'), `closer closes: ${colons}`)
    assert.ok(!lineHas(lines[4], 'markup.raw') && lineHas(lines[4], 'markup.bold'), `body after fence is prose: ${colons}`)
    assert.ok(!lineHas(lines[7], 'markup.raw') && lineHas(lines[7], 'markup.bold'), `after the container is prose: ${colons}`)
  }
})

test('a div opener takes an attribute block', () => {
  const cases = [
    ['::: note {#id}', 'entity.name.type.div', '{#id}'],
    ['::: {.warning}', 'punctuation.definition.div', '{.warning}'],
    ['::: note "Title" {.x}', 'entity.name.type.div', '{.x}'],
    ['::: figure {#f}', 'entity.name.type.figure-group', '{#f}'],
    ['> ::: note {.q}', 'entity.name.type.div', '{.q}'],
    [':::note{.x}{k=v :de}', 'entity.name.type.div', '{.x}{k=v :de}'],
    ['::: note\t{.x}', 'entity.name.type.div', ''],
    ['::: | {.x}', 'punctuation.definition.div', ''],
    ['::: | "T" {.x}', 'punctuation.definition.div', ''],
    ['::: > [L] {.x}', 'punctuation.definition.div', ''],
    ['::: note {#a\t.x}', 'entity.name.type.div', ''],
    ['::: note "say \\"hi\\"" {.x}', 'entity.name.type.div', '{.x}'],
    [':::figure{#f}', 'entity.name.type.figure-group', '{#f}'],
    [':::note "Example: >x" {#ok}', 'entity.name.type.div', '{#ok}'],
    ['::: note "see ::: >" {.x}', 'entity.name.type.div', '{.x}'],
    ['::: note! {.x}', 'entity.name.type.div', ''],
    ['::: note [L] "Title" {.x}', 'entity.name.type.div', ''],
  ]
  for (const [opener, scope, attributes] of cases) {
    const [line] = tokenize(opener)
    assert.ok(lineHas(line, scope), `${opener} opens: ${scope}`)
    const scoped = line.filter((t) => has(t, 'meta.attributes')).map((t) => t.text).join('')
    assert.equal(scoped, attributes, `attribute scope on ${opener}`)
  }
})

test('an opener that is no div opener stays text', () => {
  for (const line of [':::{.x}', ':::\t{.x}']) {
    const [tokens] = tokenize(line)
    assert.ok(!lineHas(tokens, 'markup.other.div'), `${JSON.stringify(line)} is text`)
  }
})

test('a backtick anywhere in the info string keeps the line from opening a fence', () => {
  const lines = tokenize('```js "a`b" {.x}\nnot *code*\n\nafter *em*')
  assert.ok(!lineHas(lines[0], 'punctuation.definition.raw.begin'))
  assert.ok(lineHas(lines[1], 'markup.bold') && !lineHas(lines[1], 'markup.raw'))
})

test('a figure group with attributes keeps its caption slot', () => {
  for (const [src, at] of [
    ['::: figure {#f}\n![a](b.png)\n:::\n^ cap', 3],
    [':::figure{#f}\n![a](b.png)\n:::\n^ cap', 3],
    ['::: figure {title=a\u00a0b}\n![a](b.png)\n:::\n^ cap', 3],
    ['- ::: figure {#f}\n  ![a](b.png)\n  :::\n  ^ cap', 3],
    ['> ::: figure {#f}\n> ![a](b.png)\n> :::\n> ^ cap', 3],
  ]) {
    const lines = tokenize(src)
    assert.ok(lineHas(lines[at], 'markup.table.caption'), `caption under ${JSON.stringify(src)}`)
  }
})

test('a div with attributes still closes, and a fence with attributes inside it too', () => {
  const lines = tokenize(':::: outer\n::: inner {.a}\n```js {.b}\nq\n```\n:::\nstill *in*\n::::\n\nout *em*')
  assert.ok(lineHas(lines[4], 'punctuation.definition.raw.end'))
  assert.ok(lineHas(lines[6], 'markup.bold') && !lineHas(lines[6], 'markup.raw'))
  assert.ok(lineHas(lines[9], 'markup.bold') && !lineHas(lines[9], 'markup.raw'))
})

// Variant sweep: run length x language x title/label x attribute form x host.
test('every generated opener variant opens, closes and leaves the next paragraph alone', () => {
  const runs = ['```', '````']
  const languages = ['', 'js', 'python', 'carve', 'c++', '=html', 'unknown-lang']
  const middles = ['', ' "T"', ' [l]', ' "T" [l]']
  const tails = [' {.x}', '{.x}', ' {#i .c k=v}', ' {.a}{.b}', ' {k="}"}', ' {.x} {.y}', ' words', ' {.x', '\t{.x}', '  {.x}', '{_a}', '']
  const hosts = [
    { wrap: (l) => l, closer: (r) => r },
    { wrap: (l) => `- ${l}`, closer: (r) => `  ${r}`, body: '  ' },
    { wrap: (l) => `> ${l}`, closer: (r) => `> ${r}`, body: '> ' },
  ]
  let count = 0
  for (const run of runs) for (const language of languages) for (const middle of middles) for (const tail of tails) for (const host of hosts) {
    const body = host.body ?? ''
    const src = `${host.wrap(run + language + middle + tail)}\n${body}code *x*\n${host.closer(run)}\n\nafter *em*`
    assertFence(src, { open: 0, close: 2, after: 4 })
    count++
  }
  assert.ok(count > 500, `swept ${count} variants`)
})
