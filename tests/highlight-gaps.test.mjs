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
const INCLUDE = 'meta.directive.include.carve'
const HEAD = 'entity.name.section.carve'
const CAPTION = 'string.unquoted.caption.carve'
const MARK = 'punctuation.definition.list.begin.carve'
const DEFINITION = 'markup.list.definition.carve'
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
  'attribute values and language tags': [
    ['| a | {:longlanguage}\n^ Cap', 'Cap', CAPTION], ['| a | {:longlanguage}', '|', PIPE],
    ['| a | {title=a\u00a0b}\n^ Cap', 'Cap', CAPTION], ['| a | {title=a\u00a0b}', 'title', 'entity.other.attribute-name.carve'],
    ['[x]{:longlanguage-abcdefghij}', ':longlanguage-abcdefghij', 'entity.other.attribute-name.language.carve'],
    ['-{:longlanguage} b', '-', MARK],
    ['| a | {:a-}', '{:a-}', null], ['| a | {title=a\tb}', '{title', null],
  ],
  'an include below a plus': [
    ['- x\n+\n{{ a.crv }} y\n{{ b.crv }}', 'b.crv', null], ['- x\n+\n{{ a.crv }} y\n%% c\n{{ b.crv }}', 'b.crv', null],
    ['> x\n+\n{{ a.crv }}', 'a.crv', INCLUDE],
    ['- x\n+\n{{ a.crv }}\n{{ b.crv }}', 'b.crv', INCLUDE], ['- x\n+\n%% c\n{{ a.crv }}', 'a.crv', INCLUDE],
    ['- x\n+\n%% #region-x\n{{ a.crv }}', 'a.crv', INCLUDE], ['- x\n+\n%% #region-x\n  {{ a.crv }}', 'a.crv', null],
  ],
  'a comment that is no region marker': [
    ...['#region-x', '#regionx', '#region', '#region a b', '#region é', '#region -a', '#region 1', '#region.x', '#endregion a b', '#Region a']
      .map((marker) => [`p\n%% ${marker}\n# H`, '# H', null]),
    ...['#region x', '#region\tx ', '#endregion', '#endregion ', '#endregion x', ' #region a-b'].map((marker) => [`p\n%% ${marker}\n# H`, 'H', HEAD]),
  ],
  'one title and one attribute block per definition': [
    ['[r]: /u\n  "A"\n  "B" {.n}', '.n', null], ['[r]: /u\n  "A" {.n}\n  {.m}', '.m', null],
    ['[r]: /u {.c}\n  "B"', 'B', null], ['[r]: /u "A"\n  {.c}\n  {.d}', '.d', null], ['[r]: /u\n  {.c}\n  {.d}', '.d', null],
    ['[r]: /{id}\n  "T"', '"T"', TITLE], ['[r]: /{id}\n  "T"\n  {.c}', '.c', CLASS], ['[r]: /{id}\n  {.c}', '.c', CLASS],
    ['[r]: {id}\n  "T"', '"T"', TITLE], ['[r]: /u\n  "A" {.n}', '.n', CLASS], ['[r]: /u  \n  "T"  ', '"T"', TITLE],
    ['[r]: /{id}\n# H', 'H', HEAD], ['[r]: /u\n[s]: /v\n  "T"', '"T"', TITLE],
  ],
  'a term behind a list marker': [
    ['- :: T\n  :  D', 'T', TERM], ['- :: T\n  :  D', ':', DEFINITION], ['1. :: T\n   :  D', 'T', TERM], ['- - :: T\n    :  D', ':', DEFINITION],
    ['- :: T\n  :: U', 'U', TERM], ['- :: T\n     go', '     go', TERM], ['> - :: T\n>   :  D', 'T', TERM], ['> - :: T\n>   :  D', ':', DEFINITION], ['> 1. :: T\n>    : D', ':', DEFINITION], ['> > - :: T\n> >   :  D', ':', DEFINITION], ['> > - :: T\n> >   :  D\n> >\n> > # H', 'H', HEAD], ['> 10000. :: T\n>        :  D', ':', DEFINITION],
    ['- :: T\n  more\n  :  D', 'more', null], ['- :: T\n- c', 'c', null], ['- :: T\n- c', '-', MARK], ['- :: T\n\n# H', 'H', HEAD],
    ['- :: T\n   more\n  : D', '   more', TERM], ['- :: T\n   more\n  : D', ':', DEFINITION], ['- :: T\n   : D', '   : D', TERM], ['- :: T\n   :: U', '   :: U', TERM],
    ['1. :: T\n   : D', ':', DEFINITION], ['1. :: T\n    : D', '    : D', TERM], ['1. :: T\n  : D', ': D', null], ['- :: T\n   - x', '-', MARK], ['- :: T\n   - x', 'x', null],
    ['- :: T\n\n  : D', ':', DEFINITION], ['- ::T', '::T', null], ['- :  D', ':  D', null], ['- :: T\n  :  D\n\n  p', 'p', null],
  ],
  'a list marker behind a marker': [
    ['- -{.c} b', '-', MARK], ['- -{.c} b', '.c', CLASS], ['- - -{.c} b', '-', MARK], ['- -{.c} [x] b', 'x', state('done')],
    ...['1.', '1)', 'a.', 'a)', 'iv.', '.'].flatMap((marker) => [[`- ${marker} b`, marker, MARK], [`- ${marker}{.c} b`, marker, MARK]]),
    ['1. - b', '-', MARK], ['1. -{.c} b', '.c', CLASS], ['-{.c} - b', '-', MARK], ['- 1. - b', '-', MARK], ['- [x] - b', '-', MARK],
    ['> - 1.{.c} b', '1.', MARK], ['[^a]: - b', '-', MARK], [':: T\n:  1. b', '1.', MARK], ['::: note\n- -{.c} b\n:::', '-', MARK],
    // C2-B-036, C2-B-040 and C2-B-043 decide what is a marker.
    ...['A. Smith', 'IV. x', 'civil. law', 'civil) law', 'iiii. x', 'MIX. x', '1234567890. x', '. . . and then silence', '. . x'].map((text) => [`- ${text}`, text, null]),
    ...['A.  x', 'A) x', 'IV.  x', 'mix. x', 'iv) x', 'm. x', '12. x', '. 1. . x', 'A.{.c}  x'].map((text) => [`- ${text}`, text.match(/^[^ {]+/)[0], MARK]),
    ['- 1. A. x', 'A. x', null], ['- -{} b', '-{} b', null], ['- a -{.c} b', 'a -', null], ['- 1.b', '1.b', null], ['- -{.c} b\n- d', 'd', null],
  ],
  'attributes glued to inline markup in a heading': [
    ...['*x*', '/x/', '`x`', '[x]', '[x](u)', '{*x*}', '![a](u)', '$`x`', '<http://x.y>', ':term[a]'].map((host) => [`# ${host}{.c}`, '.c', CLASS]),
    ...['{^x^}', '{,x,}', '{+x+}', '{-x-}', '{=x=}', '{_x_}', '{~x~}', ':heart:', '<a@b.c>', '[x][r]', '^[x]', '[x](u "t t")', '*a /b/*', '/a (b)/', 'x *y z*', '`` a ``', 'x{^2^}'].map((host) => [`# ${host}{.c}`, '.c', CLASS]),
    ['# *x*{.c}{.d}', '.d', CLASS], ['# *x*{t="}"} y', '"}"', 'string.quoted.double.attribute.carve'], ['# *x*{.c} y', ' y', 'entity.name.section.carve'],
    ['# *x*{.c}', '{', BEGIN], ['- # *x*{.c}', '.c', CLASS],
  ],
  'a heading that a plus attaches': [
    ['- a\n+\n# H', 'H', HEAD], ['- a\n+\n= H', 'H', HEAD], ['- a\n+\n%% c\n# H', 'H', HEAD], ['> a\n+\n# H', 'H', HEAD], ['1. a\n+\n## H', 'H', HEAD],
    ...['- x', '1. x', 'iv. x', '-{.c} x'].map((item) => [`- a\n+\n# H\n  ${item}\n  ${item}`, item.match(/^[^ {]+/)[0], MARK]),
    ...['more', 'A. x', ': D'].map((text) => [`- a\n+\n# H\n  ${text}`, `  ${text}`, HEAD]), ['> a\n+\n# H\n  - x', '  - x', HEAD],
    ['- a\n+\n# H\n+\n# I', 'I', HEAD], ['- a\n+\n+\n# H', '# H', null], ['- a\n+\n+\n- b\n- c', '-', 'markup.list.unnumbered.carve'], ['1. a\n+\n+\ntext\n2. b', '2.', 'markup.list.numbered.carve'], ['- a\n+\n+\n# H\n\n# I', 'I', HEAD], ['- a\n+\n# H\n- c', '-', MARK], ['- a\n+\n# H\nmore', 'more', null],
    ['- a\n+\ntext\n# H', '# H', null], ['- a\n+\n  # H', '# H', null], ['- a\n  - b\n  +\n  # H', '# H', null],
  ],
  'a caption below an indented host': [
    ...['```\n  y\n  ```', '```js\n  y\n  ```', '![a](u)', '| a |', '$$`x`', '> q', '::: figure\n  x\n  :::'].flatMap((host) => [
      [`  ${host}\n^ Cap`, 'Cap', CAPTION], [`  ${host}\n  ^ Cap`, 'Cap', CAPTION], ['```\nx\n```\n  ' + host + '\n^ Cap', 'Cap', CAPTION],
      ['::: note\n  ' + host + '\n^ Cap\n:::', 'Cap', CAPTION], ...(/^[>!$]/.test(host) ? [] : [[`  ${host}\n# H`, 'H', HEAD]]), [`  ${host}\n\n- b`, '-', MARK],
    ]),
    ...['  ::: figure\n  x\n:::', '  ::: figure\n  x\n::::', '  ::: figure\n  x\n    :::', '  :::: figure\n  x\n  :::\n  :::\n::::', '  ::: >\n  x\n:::']
      .flatMap((host) => [[`${host}\n^ Cap`, 'Cap', CAPTION], [`${host}\n^ Cap\n\n[r]: /u`, '[r]:', 'constant.other.reference.link.carve']]),
    ['  :::: figure\n  x\n  :::\n  ::::\n^ Cap', '^ Cap', null],
    // A fence inside the group runs to its own closer, also over a line left of it.
    ...['figure', '>'].flatMap((kind) => [':::', '::::', 'foo'].map((line) => [`  ::: ${kind}\n  \`\`\`\n${line}\n  \`\`\`\n:::\n\n# H`, 'H', HEAD])),
    ...['figure', '>'].map((kind) => [`::: ${kind}\n1. a\n  \`\`\`\n  x\n:::\n\n# H`, 'H', HEAD]),
    // A line of quote marks alone still belongs to the quote above the caption.
    ...['> q', '> | a |', '> ![a](u)', '> ```\n> x\n> ```'].flatMap((quote) => [[`${quote}\n>\n^ Cap`, 'Cap', CAPTION], [`${quote}\n>\n\n^ Cap`, '^ Cap', null]]),
    ...['![a](u)', '| a |', '> q', '```\nx\n```', '::: figure\nx\n:::'].flatMap((host) => [[`${host}\n\n^ Cap`, '^ Cap', null], [`${host}\n\n^ Cap\n\n# H`, 'H', HEAD]]),
    ['![a](u)\nmore\n\n^ Cap', '^ Cap', null], ['![a](u)\nmore\n\n---yaml\nk: v\n---\n# H', 'k', 'entity.name.tag.yaml'], ['- ![a](u)\n\n  ^ Cap', '^ Cap', null],
    ['  ![a](u)\n\n---yaml\nk: v\n---\n# H', 'H', HEAD], ['  ![a](u)\n\n---yaml\nk: v\n---\n# H', 'k', 'entity.name.tag.yaml'],
    ...['```=html\nx\n```', '  ```=html\n  x\n  ```', '- ```=html\n  x\n  ```\n '].map((host) => [`${host}\n^ Cap`, '^ Cap', null]),
    ['p\n  ![a](u)\n^ Cap', '^ Cap', null], ['  ![a](u)\n# H', '# H', null], ['![a](u)\n# H', '# H', null], ['  $$`x`\n# H', '# H', null], ['- a\n\n  ```\n  y\n  ```\n^ Cap', '^ Cap', null],
  ],
  'an escaped space': [['a\\ b', '\\ ', 'constant.character.escape.carve']],
}

for (const [name, cases] of Object.entries(GROUPS)) {
  test(name, () => {
    for (const [source, text, scope] of cases) check(source, text, scope)
  })
}

test('attributes behind a link with brackets in its text are attributes', () => {
  for (const host of ['[![x](y)](z)', 'a [x [y] z](u)']) check(`# ${host}{.c}`, '.c', 'entity.other.attribute-name.class.carve')
})

test('a brace block in a heading is text', () => {
  const texts = ['See (draft)', 'path/', 'a/b/', 'a*b*', 'a*', '*a', 'a`', 'a]', '10:30:', 'a:heart:', '(:a:)', '{x}', '<x>', '[a](u v)', '{=a+}', '^a^', '_a_', '~a~',
    '\\[x]', '\\[a](u)', '!\\[x](u)', '\\<http://a.b>', '\\:heart:', '\\{+a+}', 'x](u)', '<12:30>', '<a@b>', '{++}', '{*a*']
  for (const source of ['# Head {#id}', ...texts.map((text) => `# ${text}{.c}`)]) {
    const list = tokens(source)
    assert.ok(!list.some((token) => token.scopes.some((scope) => /\.tag\.|attribute/.test(scope))), JSON.stringify(list))
  }
})

test('long lines of the new patterns tokenize in linear time', () => {
  const time = (source) => {
    const start = performance.now()
    let stack = tm.INITIAL
    for (const line of source.split('\n')) stack = grammar.tokenizeLine(line, stack).ruleStack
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
    'markers behind a marker': (n) => '- ' + '1. '.repeat(n),
    'task boxes behind a marker': (n) => '- ' + '1. [x] '.repeat(n / 2),
    'open braces in a heading': (n) => '# ' + '{'.repeat(n * 2),
    'marker attributes behind a marker': (n) => '- 1.{' + ' .a'.repeat(n),
    'a long language tag': (n) => '| a | {:' + 'a-'.repeat(n) + '!}',
    'glued attributes in a heading': (n) => '# ' + '*x*{.c}'.repeat(n / 4),
    'open glued attributes in a heading': (n) => '# ' + '*{.c '.repeat(n),
    'open comments in a bold run': (n) => '*a' + ' {% b'.repeat(n),
    'a long colon run': (n) => ':'.repeat(n) + ' x',
    'a long colon run in a figure': (n) => '::: figure\n' + ':'.repeat(n) + ' x',
    'a long colon run in an indented figure': (n) => '  ::: figure\n  ' + ':'.repeat(n) + ' x',
    'a long colon run in a note': (n) => '::: note\n' + ':'.repeat(n) + ' x',
    'a long region name': (n) => '%% #region ' + 'a'.repeat(n) + ' !',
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

test('a definition left or right of a quoted term column is quoted text', () => {
  for (const source of ['> - :: T\n>    : D', '> - :: T\n>  : D']) {
    const hits = tokens(source).filter((token) => token.text.includes(': D'))
    assert.ok(hits.length && hits.every((token) => !token.scopes.includes(DEFINITION)), source)
  }
})
