import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  LIST_INDENT_COMMAND,
  isListItemLine,
  listIndentEdits,
  mergeListIndentEdits,
  selectedListLines,
  selectionIndentEdits,
  serverHasListIndent,
  useDefaultKey,
  withoutSelectedSiblings,
  type LspRange,
  type LspTextEdit,
} from './list-indent.js'
import { assertLinearGrowth } from './growth.test.helper.js'

const items = [
  '-', '- ', '- a', '* a', '1. a', '10) a', 'a. a', 'B) a', 'iv. a', 'XII) a', '. a', '.',
  '- [ ] todo', '- [x] done', '- [>] moved', '- [?] q', '- [-] gone', '- [X]', '- [_] x',
  '  - nested', '> - quoted', '> > 1. deep', '- - a',
  '-{.red} two', '1.{#id} a', '-{ .red key="} x" }{.b} a', "- -{a='}'} b", '.{:x} a',
  '-{delimiter={} second', '-{: _k=1 b}{#x} a',
  '- - -', '* * *',
]
const notItems = [
  '', 'text', '+ a', '+', '-a', '1.5 apples', '(1) a', '---', '***', '_ _ _',
  'ab. a', 'Iv. a', '> ', '> text', '-\ta', '1', 'text - a',
  '-{.red}two', '-{} a', '-{+a+} b', '-{=a=} b', '-{.red', '-{a="} b', '+{.x} y',
  '-{x+y} a', '-{.a.b} c', '-{_k} a', '-{a=} b',
]

for (const line of items) {
  test(`list item line: ${JSON.stringify(line)}`, () => {
    assert.equal(isListItemLine(line), true)
  })
}

for (const line of notItems) {
  test(`not a list item line: ${JSON.stringify(line)}`, () => {
    assert.equal(isListItemLine(line), false)
  })
}

const at = (line: number, character = 0): LspRange => ({
  start: { line, character },
  end: { line, character },
})
const span = (fromLine: number, fromChar: number, toLine: number, toChar: number): LspRange => ({
  start: { line: fromLine, character: fromChar },
  end: { line: toLine, character: toChar },
})

test('a cursor on a list line selects that line only', () => {
  const text = '- a\n- b\ntext\n'
  assert.deepEqual(selectedListLines(text, [at(1, 3)]), [1])
  assert.deepEqual(selectedListLines(text, [at(2, 1)]), [])
})

test('a multi-line selection keeps the list lines it covers', () => {
  const text = '- a\n  more\n- b\n- c\n'
  assert.deepEqual(selectedListLines(text, [span(0, 1, 2, 2)]), [0, 2])
})

test('a selection or cursor that does not start on a list line selects nothing', () => {
  const text = 'para\n- a\n- b\n'
  assert.deepEqual(selectedListLines(text, [span(0, 0, 2, 1)]), [])
  assert.deepEqual(selectedListLines(text, [at(1), at(0)]), [])
  assert.deepEqual(selectedListLines(text, []), [])
})

test('a selection ending at column 0 leaves that line out', () => {
  assert.deepEqual(selectedListLines('- a\n- b\n- c\n', [span(0, 0, 2, 0)]), [0, 1])
  assert.deepEqual(selectedListLines('- a\n- b\n', [span(1, 0, 0, 0)]), [0])
})

test('multiple cursors collect each line once, ascending', () => {
  assert.deepEqual(selectedListLines('- a\n- b\n- c\n', [at(2), at(0), at(2, 2)]), [0, 2])
})

test('list lines inside a code fence are left alone', () => {
  const text = '- a\n```\n- b\n```\n- c\n'
  assert.deepEqual(selectedListLines(text, [span(0, 0, 4, 1)]), [0, 4])
  assert.deepEqual(selectedListLines(text, [at(2)]), [])
})

test('out-of-range selections select nothing', () => {
  assert.deepEqual(selectedListLines('- a', [at(5)]), [])
})

const edit = (line: number, from: number, to: number, newText: string): LspTextEdit => ({
  range: span(line, from, line, to),
  newText,
})
const uri = 'file:///doc.crv'

test('a TextEdit[] answer is taken as is', () => {
  const edits = [edit(1, 0, 0, '  ')]
  assert.deepEqual(listIndentEdits(edits, uri), edits)
})

test('null, an empty list and acknowledgements read as no edit', () => {
  for (const answer of [null, undefined, [], true, false, 0, {}, 'ok', { applied: true }]) {
    assert.deepEqual(listIndentEdits(answer, uri), [], JSON.stringify(answer))
  }
})

test('a WorkspaceEdit answer yields the edits for this document', () => {
  const edits = [edit(1, 0, 0, '  ')]
  assert.deepEqual(listIndentEdits({ changes: { [uri]: edits, 'file:///other.crv': [] } }, uri), edits)
  assert.deepEqual(listIndentEdits({ changes: { 'file:///doc%2Ecrv': edits } }, uri), edits)
  assert.deepEqual(
    listIndentEdits({ documentChanges: [{ textDocument: { uri, version: 3 }, edits }] }, uri),
    edits,
  )
  assert.deepEqual(listIndentEdits({ changes: {} }, uri), [])
  assert.deepEqual(
    listIndentEdits({ changes: { 'file:///C%3A/doc.crv': edits } }, 'file:///c:/doc.crv'),
    edits,
  )
})

test('edits for another document are never taken', () => {
  const edits = [edit(1, 0, 0, '  ')]
  assert.deepEqual(listIndentEdits({ changes: { 'file:///other.crv': edits } }, uri), [])
  assert.deepEqual(
    listIndentEdits({ documentChanges: [{ textDocument: { uri: 'file:///other.crv' }, edits }] }, uri),
    [],
  )
})

test('malformed edits in an answer are dropped', () => {
  const good = edit(0, 0, 0, '  ')
  assert.deepEqual(listIndentEdits([good, { newText: 'x' }, null, { range: good.range }], uri), [good])
})

test('per-line answers merge into one edit', () => {
  const a = [edit(1, 0, 0, '  ')]
  const b = [edit(3, 0, 0, '  ')]
  assert.deepEqual(mergeListIndentEdits([a, [], b]), [...a, ...b])
})

test('an answer overlapping an earlier one is dropped whole', () => {
  const parent = [edit(1, 0, 0, '  '), edit(2, 0, 0, '  ')]
  const child = [edit(2, 0, 0, '  ')]
  assert.deepEqual(mergeListIndentEdits([parent, child]), parent)
  const replace = [edit(4, 0, 2, '')]
  const inside = [edit(4, 1, 1, ' ')]
  assert.deepEqual(mergeListIndentEdits([replace, inside]), replace)
})

test('a selected sibling keeps its own answer', () => {
  const text = '- parent\n  1. a\n  2. b\n  3. c\n'
  const first = [edit(1, 0, 5, '1. '), edit(2, 0, 5, '   1. '), edit(3, 0, 5, '   2. ')]
  const second = [edit(2, 0, 5, '2. '), edit(3, 0, 5, '   1. ')]
  assert.deepEqual(withoutSelectedSiblings(text, [1, 2], [first, second]), [first.slice(0, 1), second])
})

test('a selected sibling without an answer goes along with the item before it', () => {
  const text = '- p\n  1. a\n  2. b\n  +\n  para\n'
  const first = [edit(1, 0, 5, '1. '), edit(2, 0, 5, '   1. '), edit(3, 0, 0, ' '), edit(4, 0, 0, ' ')]
  assert.deepEqual(withoutSelectedSiblings(text, [1, 2], [first, []]), [first, []])
})

test('a selected child still moves with its parent', () => {
  for (const text of ['- p\n  - a\n    - b\n', '> - p\n>   - a\n>     - b\n', '- p\n\t- a\n\t\t- b\n', '- p\n  - a\n\t- b\n']) {
    const parent = [edit(1, 0, 2, ''), edit(2, 0, 2, '')]
    const answers = withoutSelectedSiblings(text, [1, 2], [parent, [edit(2, 0, 2, '')]])
    assert.deepEqual(mergeListIndentEdits(answers), parent, text)
  }
})

test('only a server that lists carve.listIndent is asked', () => {
  assert.equal(serverHasListIndent(['carve.previewHtml', 'carve.listIndent']), true)
  assert.equal(serverHasListIndent(['carve.previewHtml', 'carve.showAst']), false)
  assert.equal(serverHasListIndent(undefined), false)
})

test('the key falls back when the server cannot or did not edit', () => {
  assert.equal(useDefaultKey({ serverReady: false, edits: 0, documentChanged: false }), true)
  assert.equal(useDefaultKey({ serverReady: true, edits: 0, documentChanged: false }), true)
  assert.equal(useDefaultKey({ serverReady: true, edits: 2, documentChanged: false }), false)
  assert.equal(useDefaultKey({ serverReady: true, edits: 0, documentChanged: true }), false)
})

// The contract half: the installed server's own walk, not a hand-written answer.
const lspDist = join(dirname(createRequire(import.meta.url).resolve('@markup-carve/carve-lsp/package.json')), 'dist')

test('the installed server advertises carve.listIndent and its edits pass through', async () => {
  const server = readFileSync(join(lspDist, 'server.js'), 'utf8')
  assert.ok(server.includes(`'${LIST_INDENT_COMMAND}'`), 'carve-lsp no longer registers carve.listIndent')
  const format = (await import(pathToFileURL(join(lspDist, 'format.js')).href)) as {
    listIndentEdits: (source: string, line: number, direction: 'indent' | 'outdent') => unknown
  }
  const uri = 'file:///doc.crv'
  const answer = format.listIndentEdits('- a\n- b\n', 1, 'indent')
  const edits = listIndentEdits(answer, uri)
  assert.ok(edits.length > 0, JSON.stringify(answer))
  assert.deepEqual(edits, answer)
  assert.deepEqual(listIndentEdits(format.listIndentEdits('- a\n', 0, 'indent'), uri), [])
  for (const item of ['-{.red} two', '- - -']) {
    assert.ok(listIndentEdits(format.listIndentEdits(`- one\n${item}\n`, 1, 'indent'), uri).length > 0, item)
  }
})

test('an outdent of several items gives what the installed server gives for each', async () => {
  const format = (await import(pathToFileURL(join(lspDist, 'format.js')).href)) as {
    listIndentEdits: (source: string, line: number, direction: 'indent' | 'outdent') => LspTextEdit[]
  }
  const outdent = (text: string, lines: number[]): string => {
    const answers = lines.map((line) => format.listIndentEdits(text, line, 'outdent') ?? [])
    const rows = text.split('\n')
    const edits = mergeListIndentEdits(withoutSelectedSiblings(text, lines, answers))
    for (const { range, newText } of edits.sort((a, b) => b.range.start.character - a.range.start.character)) {
      assert.equal(range.start.line, range.end.line)
      const row = rows[range.start.line]
      rows[range.start.line] = row.slice(0, range.start.character) + newText + row.slice(range.end.character)
    }
    return rows.join('\n')
  }
  assert.equal(outdent('- parent\n  1. a\n  2. b\n', [1, 2]), '- parent\n1. a\n2. b\n')
  assert.equal(outdent('- parent\n  1. a\n  2. b\n  3. c\n', [1, 2]), '- parent\n1. a\n2. b\n   1. c\n')
  assert.equal(outdent('> - p\n>   - a\n>     - x\n>   - b\n', [1, 2, 3]), '> - p\n> - a\n>   - x\n> - b\n')
})

test('a selection is one request, and its siblings move as the server answers them', async () => {
  const uri = 'file:///a.crv'
  const text = '9. Prepare\n10. Review\n11. Publish\n'
  const edit = (line: number, newText: string): LspTextEdit =>
    ({ range: { start: { line, character: 0 }, end: { line, character: 3 } }, newText })
  const asked: unknown[] = []
  const group = async (target: unknown) => { asked.push(target); return [[edit(1, '   1.')], null, [edit(2, '   2.')]] }
  assert.deepEqual(await selectionIndentEdits(group, text, [0, 1, 2], uri), [edit(1, '   1.'), edit(2, '   2.')])
  assert.deepEqual(asked, [{ lines: [0, 1, 2] }])
})

test('a server that takes one line is asked for each', async () => {
  const uri = 'file:///a.crv'
  const edit = (line: number): LspTextEdit => ({ range: { start: { line, character: 0 }, end: { line, character: 0 } }, newText: '  ' })
  const asked: unknown[] = []
  const single = async (target: { lines: number[] } | { line: number }) => {
    asked.push(target)
    return 'line' in target ? [edit(target.line)] : null
  }
  assert.deepEqual(await selectionIndentEdits(single, '- a\n- b\n- c\n', [1, 2], uri), [edit(1), edit(2)])
  assert.deepEqual(asked, [{ lines: [1, 2] }, { line: 1 }, { line: 2 }])
  asked.length = 0
  await selectionIndentEdits(single, '- a\n- b\n', [1], uri)
  assert.deepEqual(asked, [{ line: 1 }])
})

test('the engine reads every list item line of this file as a list', async () => {
  const { parse } = await import('@markup-carve/carve')
  const hasList = (line: string): boolean => JSON.stringify(parse(`${line}\n`).children).includes('"type":"list"')
  for (const line of items.filter((item) => !/^-?\.?\s*$/.test(item))) assert.equal(hasList(line), true, line)
  for (const line of notItems) assert.equal(hasList(line), false, line)
})

test('a long attribute block is matched without backtracking', () => {
  assertLinearGrowth((n) => { isListItemLine(`-${'{.a b=\'c\'}'.repeat(n)}{.a`) }, 20_000)
  assertLinearGrowth((n) => { isListItemLine(`-{${'a'.repeat(n)}`) }, 100_000)
})
