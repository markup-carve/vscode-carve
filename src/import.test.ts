import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { convertToCarve, IMPORT_EXTENSIONS, importFormatFor, importTargetPath } from './import.js'

const here = dirname(fileURLToPath(import.meta.url))

test('the import format follows the file extension, case-insensitively', () => {
  assert.equal(importFormatFor('/docs/readme.md'), 'markdown')
  assert.equal(importFormatFor('/docs/README.MARKDOWN'), 'markdown')
  assert.equal(importFormatFor('/site/page.html'), 'html')
  assert.equal(importFormatFor('/site/page.HTM'), 'html')
  assert.equal(importFormatFor('/docs/notes.crv'), undefined)
  assert.equal(importFormatFor('/docs.md/notes'), undefined)
  assert.equal(importFormatFor('/docs/.md'), undefined)
})

test('the target is the sibling .crv with only the last extension swapped', () => {
  assert.equal(importTargetPath('/docs/readme.md'), '/docs/readme.crv')
  assert.equal(importTargetPath('/docs/v1.2/page.html'), '/docs/v1.2/page.crv')
  assert.equal(importTargetPath('/docs/archive.tar.md'), '/docs/archive.tar.crv')
})

test('Markdown converts through the engine migration without counting clean assessments as losses', () => {
  const { carve, diagnostics } = convertToCarve('# Title\n\n**bold** and *em*\n', 'markdown')
  // C2-W-035: the 0.2 writer spells a heading with `=`.
  assert.equal(carve, '= Title\n\n*bold* and /em/\n')
  assert.equal(diagnostics, 0)
  assert.equal(convertToCarve('[a]: /u\n\nsee [a]\n', 'markdown').diagnostics, 0)
})

// Three Markdown shapes the engine imported wrongly until 0.1.10. The command
// writes whatever the engine returns straight to a .crv file, so a fidelity
// regression here reaches the user's document rather than a diagnostic. Each
// case fails against 0.1.9.
test('Markdown import escapes a bracket an emphasis span crosses', () => {
  // 0.1.9 returned "/a [b/ c]" under 0.1 rules, where the bracket re-read as
  // markup. C2-W-088: 0.2 escapes only an opener that would form a construct,
  // and this bracket forms none, so it stays bare and the emphasis still reads.
  assert.equal(convertToCarve('*a [b* c]\n', 'markdown').carve, '/a [b/ c]\n')
})

test('Markdown import keeps a lazy continuation inside its quote', () => {
  // 0.1.9 read the line below as a setext underline and hoisted a heading out
  // of the quote.
  assert.equal(convertToCarve('> text\nlazy\n===\n', 'markdown').carve, '> text\n> lazy\n> ===\n')
})

test('Markdown import keeps the deactivated outer link as text', () => {
  // Carve links never nest, so 0.1.9's "[a [b](/in) c](/out)" collapsed to one
  // outer link and dropped the inner one.
  assert.equal(
    convertToCarve('[a [b](/in) c](/out)\n', 'markdown').carve,
    // C2-W-088: only the leftmost opener that would form a link is escaped.
    '\\[a [b](/in) c](/out)\n',
  )
})

test('HTML converts through the engine importer and counts only losses', () => {
  assert.deepEqual(convertToCarve('<h1>Title</h1><p><b>bold</b></p>', 'html'), {
    // C2-W-035: the 0.2 writer spells a heading with `=`.
    carve: '= Title\n\n*bold*\n',
    diagnostics: 0,
  })
  assert.equal(convertToCarve('<p>x<script>alert(1)</script></p>', 'html').diagnostics, 1)
  assert.equal(convertToCarve('<a title="a\nb" href="/x">x</a>', 'html').diagnostics, 1)
})

test('HTML import writes no visible widths line above a table with one sized column', () => {
  const { carve, diagnostics } = convertToCarve(
    '<table><colgroup><col><col style="width:30%"></colgroup><tr><td>a</td><td>b</td></tr></table>', 'html')
  assert.ok(!carve.includes('widths='), carve)
  assert.match(carve, /^\| a \| b \|/)
  assert.equal(diagnostics, 1)
})

test('Markdown counts a denied link once despite its degraded assessments', () => {
  assert.equal(convertToCarve('[x](javascript:alert(1))\n', 'markdown').diagnostics, 1)
})

test('the explorer menu offers the import on every extension the command accepts', () => {
  const manifest = JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')) as {
    contributes: { menus: Record<string, { command: string; when?: string }[]> }
  }
  const entry = manifest.contributes.menus['explorer/context']?.find(
    (item) => item.command === 'carve.importFile',
  )
  assert.ok(entry?.when, 'carve.importFile is missing from the explorer context menu')
  const [, pattern, flags] = /\/(.+)\/(\w*)$/.exec(entry.when) ?? []
  const matcher = new RegExp(pattern, flags)
  for (const ext of IMPORT_EXTENSIONS) assert.ok(matcher.test(ext), `${ext} is not matched`)
  assert.equal(matcher.test('.crv'), false)
})

test('losses past the engine limit are counted', () => {
  const lessons = Array.from({ length: 120 }, (_, i) => `<p>Lesson ${i + 1}</p><video src="${i + 1}.mp4"></video>`).join('\n')
  assert.equal(convertToCarve(lessons, 'html').diagnostics, 120)
})
