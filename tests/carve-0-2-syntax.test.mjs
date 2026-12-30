/**
 * Carve 0.2 source changes, asserted on the TextMate grammar.
 *
 * Each case is a spec example or upgrade entry from markup-carve/carve `next2`
 * (`spec/0.2/UPGRADING.md`, `syntax-blocks.md`, `syntax-inline.md`), and the set
 * mirrors the 0.2 TextMate assertions in markup-carve/carve-grammars `next2`.
 * The expected readings were checked against the 0.2 reference engine.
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
  loadGrammar: async () =>
    vsctm.parseRawGrammar(
      readFileSync(resolve(root, 'syntaxes/carve.tmLanguage.json'), 'utf8'),
      'carve.tmLanguage.json',
    ),
})

const grammar = await registry.loadGrammar('source.carve')

function tokenize(src) {
  let state = vsctm.INITIAL
  const out = []
  for (const line of src.split(/\r\n|\r|\n/)) {
    const r = grammar.tokenizeLine(line, state)
    state = r.ruleStack
    for (const t of r.tokens) out.push({ line, text: line.substring(t.startIndex, t.endIndex), scopes: t.scopes })
  }
  return out
}

/** The source text of every token that carries `scope`. */
const covered = (src, scope) =>
  tokenize(src).filter((t) => t.scopes.some((s) => s.includes(scope))).map((t) => t.text).join('')
const hasScope = (src, scope) => covered(src, scope) !== ''

const HEADING = 'markup.heading.carve'
const BREAK = 'meta.separator.thematic-break.carve'
const FENCE = 'markup.raw.block.fenced.code.carve'
const COMMENT = 'comment.block.carve'

for (const [source, scope] of [
  ['= Heading\n', HEADING],
  ['== Heading\n', HEADING],
  [' # H\n', HEADING],
  [' = H\n', HEADING],
  ['***\n', BREAK],
  ['﻿***\n', BREAK],
  ['```js\nx\n```\n', FENCE],
  ['%% #region name\n', 'comment.line.percent.carve'],
  ['a {_underlined_} b', 'markup.underline.text.carve'],
  ['{~struck~}', 'markup.strikethrough.carve'],
  ['{=marked=}', 'markup.highlight.carve'],
  ['{^sup^}', 'markup.superscript.carve'],
  ['{,sub,}', 'markup.subscript.carve'],
  ['|={>} a |', 'keyword.operator.table.alignment.carve'],
  ['|= a|', 'keyword.operator.table.header.carve'],
  ['a. one\nb. two\n', 'punctuation.definition.list.begin.carve'],
  ['iv. one\n', 'punctuation.definition.list.begin.carve'],
  ['{.a}\np', 'meta.attributes.carve'],
  ['text\n\n# Heading', HEADING],
  ['- item\n\n= Heading\n', HEADING],
  ['> quote\n\n= Heading\n', HEADING],
  ['text\n%%%\nhidden\n%%%\n', COMMENT],
  ['text\n%% note\n', 'comment.line.percent.carve'],
]) {
  test(`0.2 scopes ${JSON.stringify(source)} as ${scope}`, () => {
    assert.ok(hasScope(source, scope), tokenize(source).map((t) => `${JSON.stringify(t.text)} ${t.scopes.join(' ')}`).join('\n'))
  })
}

for (const [source, scope, clause] of [
  ['a\n\n---\n', BREAK, 'U-044'],
  ['a\n\n___\n', BREAK, 'U-044'],
  ['~~~js\nx\n~~~\n', FENCE, 'U-116'],
  ['_underlined_', 'markup.underline.text.carve', 'U-065'],
  ['~struck~', 'markup.strikethrough.carve', 'U-066'],
  ['=marked=', 'markup.highlight.carve', 'U-067'],
  ['|=> a | b |', 'keyword.operator.table.alignment.carve', 'U-056'],
  ['|=< a |\n', 'keyword.operator.table.alignment.carve', 'CC-893'],
  ['|=a|', 'keyword.operator.table.header.carve', 'U-056'],
  ['| a | b |\n|---|--:|\n| 1 | 2 |\n', 'keyword.operator.table.alignment.carve', 'U-055'],
  ['- first\n+\n> second\n', 'continuation', 'U-014'],
  ['- +\n- b\n', 'continuation', 'U-017'],
  ['{.a\n .b}\np', 'meta.attributes.carve', 'U-032'],
  ['{~old~>new~}\n', 'markup.changed.critic.carve', 'U-069'],
  ['text\n# Heading', HEADING, 'U-001'],
  ['Some text\n> quote\n', 'markup.quote.carve', 'U-002'],
  ['Some text\n[ref]: https://example.com\n', 'meta.link.reference.definition.carve', 'U-005'],
  ['Some text\n:: term\n: description\n', 'markup.list.definition.term.carve', 'U-004'],
  [' [a]: /u\n', 'meta.link.reference.definition.carve', 'U-039'],
  ['> [ref]: /u\n', 'meta.link.reference.definition.carve', 'C2-B-081'],
  ['- item text\n# Heading\n', HEADING, 'U-006'],
  ['> quote\n# Heading\n', HEADING, 'C2-B-154'],
  [':: term\nmore term text\n: first description\n', HEADING, 'U-106'],
  ['![a\nb](/i)\n^ cap\n', 'markup.table.caption.carve', 'C2-B-017'],
]) {
  test(`0.2 leaves ${JSON.stringify(source)} without ${scope} (${clause})`, () => {
    assert.ok(!hasScope(source, scope), tokenize(source).map((t) => `${JSON.stringify(t.text)} ${t.scopes.join(' ')}`).join('\n'))
  })
}

for (const source of ['- item\n= Heading\n', '- item\n## Heading\n', '1. item\n= Heading\n', 'a. item\n= Heading\n', '> quote\n= Heading\n', '> - item\n# Heading\n']) {
  test(`a heading line under item or quote text is a lazy line: ${JSON.stringify(source)}`, () => {
    assert.ok(!hasScope(source, HEADING))
  })
}

for (const eol of ['\r', '\r\n']) {
  test(`a heading under text is paragraph text with ${JSON.stringify(eol)} line ends`, () => {
    assert.ok(!hasScope(`text${eol}= Heading${eol}`, HEADING))
    assert.ok(hasScope(`text${eol}${eol}= Heading${eol}`, HEADING))
  })
}

test('a comment fence closes only on the percent run and whitespace (U-050)', () => {
  assert.ok(covered('%%%\nhidden\n%%% visible?\nafter\n%%%\n', COMMENT).includes('after'))
  assert.ok(covered('> %%%\n> hidden\n> %%% visible?\n> after\n> %%%\n', COMMENT).includes('after'))
  assert.ok(!covered('%%%\nhidden\n%%%  \nafter\n', COMMENT).includes('after'))
})

test('a heading continues on lines indented past its marker (C2-B-001)', () => {
  assert.ok(covered('= H\n  cont\n', HEADING).includes('cont'))
  assert.ok(!covered('= H\nplain\n', HEADING).includes('plain'))
  assert.ok(covered('= H\n%% note\n  cont\n', HEADING).includes('cont'))
  assert.ok(!covered('= H\n%% #region x\n  cont\n', HEADING).includes('cont'))
  assert.ok(hasScope('= H\n  ***\nafter\n', BREAK))
  assert.ok(covered('# First\n= Second\n', HEADING).includes('Second'))
})

test('a fenced block ends at its closer and only a backtick fence opens', () => {
  assert.ok(!covered('```\nx\n```\nafter\n', FENCE).includes('after'))
  assert.ok(!covered('a. one\n   ```\n   code\n   ```\nafter\n', FENCE).includes('after'))
  assert.ok(!hasScope('- item\n  ~~~js\n  code\n  ~~~\n', FENCE))
  assert.ok(!hasScope('> ~~~js\n> code\n> ~~~\n', FENCE))
  assert.ok(hasScope('- item\n\n  ```js\n  code\n  ```\n', FENCE))
  assert.ok(hasScope('> ```js\n> code\n> ```\n', FENCE))
})

test('a substitution is braced strike text (U-069)', () => {
  assert.equal(covered('{~old~>new~}\n', 'markup.strikethrough.carve'), '{~old~>new~}')
})

test('a table row interrupts a paragraph and a region marker ends it (U-013, C2-B-137)', () => {
  assert.ok(hasScope('text\n| a |\n', 'markup.table.row.carve'))
  assert.ok(hasScope('text\n***\n', BREAK))
  assert.ok(hasScope('text\n```\nx\n```\n', FENCE))
  assert.ok(hasScope('text\n%% #region x\n\n# H\n', HEADING))
})

const LEAF = 'meta.leaf-extension.carve'
const INLINE_EXT = 'meta.extension.inline.carve'

test('a leaf extension line is a one-line block (C2-B-238, C2-B-239)', () => {
  const src = '{#intro}\n::youtube[dQw4w9WgXcQ]{title="Never gonna give you up" width=640}\n\n::embed[]\n'
  assert.equal(
    covered(src, LEAF),
    '::youtube[dQw4w9WgXcQ]{title="Never gonna give you up" width=640}::embed[]',
  )
  assert.equal(covered('::yt[a [b] `]`]{.c}  \n', LEAF), '::yt[a [b] `]`]{.c}  ')
  assert.ok(hasScope('- item\n\n  ::yt[x]\n', LEAF))
  assert.ok(hasScope('> ::yt[x]\n', LEAF))
  assert.ok(hasScope('::: note\n::yt[x]\n:::\n', LEAF))
})

for (const source of ['::yt[x] trailing\n', 'para\n::yt[x]\n', '> para\n> ::yt[x]\n', ':: term\n: d\n', '::a-[x]\n', '::yt[x\n']) {
  test(`${JSON.stringify(source)} holds no leaf or inline extension (C2-B-238, C2-I-129)`, () => {
    assert.ok(!hasScope(source, LEAF))
    assert.ok(!hasScope(source, INLINE_EXT))
  })
}

test('an inline extension name and its place (C2-I-094, C2-I-129)', () => {
  assert.equal(covered('a :_b[y] c', INLINE_EXT), ':_b[y]')
  assert.equal(covered('a :ok[z]{} c', INLINE_EXT), ':ok[z]{}')
  assert.equal(covered('a \\::n[x] c', INLINE_EXT), ':n[x]')
  for (const text of ['std::vec[0]', ':a-[x]', ':a_[x]', ':_[x]', ':1a[x]']) {
    assert.ok(!hasScope(`a ${text} b`, INLINE_EXT), text)
  }
})

const FM = 'meta.frontmatter'

test('a typed metadata block after line 1 is frontmatter (C2-B-232, C2-B-164)', () => {
  const src = '# Title\n\n---yaml\na: 1\n---\n'
  assert.equal(covered(src, 'meta.frontmatter.yaml.carve'), '---yamla: 1---')
  assert.equal(covered(src, 'punctuation.definition.frontmatter.begin.carve'), '---')
  assert.equal(covered(src, 'entity.name.type.frontmatter.carve'), 'yaml')
  assert.equal(covered(src, 'punctuation.definition.frontmatter.end.carve'), '---')
  assert.equal(covered(src, 'meta.embedded.block.yaml'), 'a: 1')
  assert.ok(hasScope('x\n\n---toml\nb = 1\n---\n', 'meta.frontmatter.toml.carve'))
  assert.ok(hasScope('x\n\n--- json\n{}\n---\n', 'meta.frontmatter.json.carve'))
  assert.equal(covered('x\n\n---custom\nq\n---\n', 'entity.name.type.frontmatter.carve'), 'custom')
})

test('pending attribute lines open a later block without a blank line (C2-B-233)', () => {
  assert.ok(hasScope('# T\n\n{#meta}\n---yaml\na: 1\n---\n', 'meta.frontmatter.yaml.carve'))
  assert.ok(hasScope('# T\n\n{#a}\n{.b}\n---toml\nb = 1\n---\n', 'meta.frontmatter.toml.carve'))
  assert.equal(covered('# T\n\n{#meta}\n---yaml\na: 1\n---\n', 'entity.other.attribute-name.id.carve'), '#meta')
  assert.ok(hasScope('x\n\n\n---yaml\na: 1\n---\n', 'meta.frontmatter.yaml.carve'))
  assert.ok(hasScope('{#meta}\n---yaml\na: 1\n---\n', 'meta.frontmatter.yaml.carve'))
  assert.ok(hasScope('# H\n{#m}\n---yaml\na: 1\n---\n', 'meta.frontmatter.yaml.carve'))
  assert.ok(hasScope('x\n\n {#meta}\n---yaml\na: 1\n---\n', 'meta.frontmatter.yaml.carve'))
  assert.ok(hasScope('{_x=v}\n---yaml\na: 1\n---\n', 'meta.frontmatter.yaml.carve'))
  assert.ok(hasScope('{title="a}b"}\n---yaml\na: 1\n---\n', 'meta.frontmatter.yaml.carve'))
})

for (const source of [
  'text\n---yaml\na: 1\n---\n',
  'x\n\n ---yaml\na: 1\n---\n',
  'x\n\n> ---yaml\n> a: 1\n> ---\n',
  '- item\n\n  ---yaml\n  a: 1\n  ---\n',
  'x\n\n---\na: 1\n---\n',
  'x\n\n---x-y\na\n---\n',
  '---x-y\na\n---\n',
  'x\n\n---yaml extra\na\n---\n',
  '::: note\n\n---yaml\na: 1\n---\n:::\n',
  '::: note\n{#m}\n---yaml\na: 1\n---\n:::\n',
  '{#?}\n---yaml\na: 1\n---\n',
  '{_x_}\n---yaml\na: 1\n---\n',
  '# H\n---yaml\na: 1\n---\n',
  '```\nx\n```\n---toml\nb = 1\n---\n',
  '| a |\n---yaml\na: 1\n---\n',
  '***\n---yaml\na: 1\n---\n',
]) {
  test(`${JSON.stringify(source)} opens no metadata block (C2-B-232, C2-B-164)`, () => {
    assert.ok(!hasScope(source, FM))
  })
}

test('a later metadata block opens below a list, a quote, a fence and a table (C2-B-232)', () => {
  const src = '- a\n\n---yaml\nk: v\n---\n\n> q\n\n---toml\nb = 1\n---\n\n```\nx\n```\n\n---json\n{}\n---\n'
  assert.equal(covered(src, 'meta.frontmatter.yaml.carve'), '---yamlk: v---')
  assert.equal(covered(src, 'meta.frontmatter.toml.carve'), '---tomlb = 1---')
  assert.equal(covered(src, 'meta.frontmatter.json.carve'), '---json{}---')
  assert.equal(covered(src, 'punctuation.definition.frontmatter.begin.carve'), '---------')
  assert.equal(covered(src, 'punctuation.definition.frontmatter.end.carve'), '---------')
  assert.equal(covered(src, 'entity.name.type.frontmatter.carve'), 'yamltomljson')
})

for (const above of ['- a\n', '1. a\n', '- a\n  - b\n', '- a\n\n  b\n', '- ```\n  x\n  ```\n', '> q\n', '```\nx\n```\n', '| a |\n',
  '![a](i.png)\n', ':: t\n: d\n', ':: t\n', '[^n]: a\n', '::: figure\nx\n:::\n']) {
  for (const gap of ['\n', '\n\n', '\n \n\n']) {
    test(`${JSON.stringify(above + gap)} lets a typed metadata block open and the document go on`, () => {
      const src = above + gap + '---yaml\nk: v\n---\n\n# H\n'
      const tokens = tokenize(src)
      assert.deepEqual(tokens.find((t) => t.text === 'yaml').scopes,
        ['source.carve', 'meta.frontmatter.yaml.carve', 'entity.name.type.frontmatter.carve'])
      assert.equal(covered(src, FM), '---yamlk: v---')
      assert.equal(covered(src, HEADING), '# H')
      assert.ok(!hasScope('::: note\n' + src + ':::\n', FM), 'text inside a div')
    })
  }
  test(`${JSON.stringify(above)} directly above a typed opener leaves it text`, () => {
    assert.ok(!hasScope(above + '---yaml\nk: v\n---\n', FM))
  })
}

test('a caption stands directly below its block', () => {
  assert.ok(hasScope('> q\n^ cap\n', 'markup.table.caption'))
  assert.ok(!hasScope('> q\n\n^ cap\n', 'markup.table.caption'))
  assert.ok(!hasScope('> q\n\n\n^ cap\n', 'markup.table.caption'))
})

// Every line but an interrupter continues the text above it (C2-B-024, U-008).
const LAZY = ['# H', '= H', '> q', '- item', '1. item', '[r]: /u', '::youtube[x]', '{$s}: v']
for (const [name, above] of [['description', ':: term\n: desc\n'], ['later description paragraph', ':: term\n: desc\n\n  para\n'],
  ['footnote', '[^n]: note\n']]) {
  for (const line of LAZY) {
    if (name === 'footnote' && line === '[r]: /u') continue // a definition ends a footnote
    test(`${JSON.stringify(line)} directly under ${name} text is text`, () => {
      assert.deepEqual(tokenize(above + line).at(-1), { line, text: line, scopes: ['source.carve'] })
    })
  }
  test(`a typed metadata opener directly under ${name} text is text`, () => {
    assert.ok(!hasScope(above + '---yaml\nk: v\n---\n', FM))
  })
}

for (const [line, scope] of [['```', FENCE], ['::: note', 'markup.other.div'], ['%%%', COMMENT], ['| a |', 'markup.table.row'], ['***', BREAK],
  [': next', 'markup.list.definition.carve'], [':: next', 'markup.list.definition.term.carve']]) {
  test(`${JSON.stringify(line)} ends description text`, () => {
    assert.ok(tokenize(':: term\n: desc\n' + line).some((t) => t.line === line && t.scopes.some((s) => s.includes(scope))))
  })
}

test('a list marker below an indented description continues the outer list', () => {
  assert.equal(covered('- a\n\n  :: t\n  : d\n- b\n', 'markup.list.unnumbered.carve'), '- - ')
})

for (const [source, text] of [['[^1]: - a\n- x', '- x'], [':: t\n: - a\n- x', '- x']]) {
  test(`${JSON.stringify(source)} opens a list item on its last line`, () => {
    assert.ok(tokenize(source).some((t) => t.line === text && t.scopes.includes('markup.list.unnumbered.carve')))
  })
}

test('a heading on a description marker line leaves no text to continue', () => {
  assert.equal(covered(':: t\n: # H\n# J', HEADING), '# J')
})
