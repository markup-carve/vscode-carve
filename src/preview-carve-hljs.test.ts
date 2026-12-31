/**
 * `carve` fences are highlighted by carve-grammars' highlight.js grammar, which
 * self-registers against the global hljs. It has to load after highlight.js, and
 * the HTML export's CDN copy has to be the version the preview bundles.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { createContext, runInContext } from 'node:vm'
import { exportHtmlDocument, previewDocument, type PreviewAssets } from './preview.js'

const require = createRequire(import.meta.url)
const grammarsDir = dirname(require.resolve('@markup-carve/carve-grammars/package.json'))
const hljsFile = require.resolve('@highlightjs/cdn-assets/highlight.min.js')

const assets = new Proxy({}, { get: (_, key) => `asset:${String(key)}` }) as PreviewAssets

function scriptSrcs(html: string): string[] {
  return [...html.matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1])
}

test('the classic script registers carve with the global hljs', () => {
  const context = createContext({})
  runInContext(readFileSync(hljsFile, 'utf8'), context)
  runInContext(readFileSync(join(grammarsDir, 'highlightjs', 'carve.js'), 'utf8'), context)
  const html = runInContext("hljs.highlight('*strong* and /emphasis/', { language: 'carve' }).value", context) as string
  assert.match(html, /<span class="hljs-/)
})

test('a list after a leading blank line is scoped without stalling the preview', () => {
  const context = createContext({})
  runInContext(readFileSync(hljsFile, 'utf8'), context)
  runInContext(readFileSync(join(grammarsDir, 'highlightjs', 'carve.js'), 'utf8'), context)
  const source = JSON.stringify('\n' + Array.from({ length: 12 }, (_, i) => `- item ${i} with *b* and \`c\``).join('\n') + '\n')
  // carve-grammars 0.1.18 left this unscoped after about a minute of CPU.
  const html = runInContext(`hljs.highlight(${source}, { language: 'carve' }).value`, context, { timeout: 10_000 }) as string
  assert.equal(html.match(/<span class="hljs-bullet">-<\/span>/g)?.length, 12)
})

test('a description marker is scoped at a footnote body column and under a term below paragraph text', () => {
  const context = createContext({})
  runInContext(readFileSync(hljsFile, 'utf8'), context)
  runInContext(readFileSync(join(grammarsDir, 'highlightjs', 'carve.js'), 'utf8'), context)
  const highlight = (source: string) =>
    runInContext(`hljs.highlight(${JSON.stringify(source)}, { language: 'carve' }).value`, context) as string
  assert.match(highlight('r[^1]\n\n[^1]: x\n\n    :: t\n    : e\n'), /<span class="hljs-punctuation"> {4}:<\/span> e/)
  assert.match(highlight('[^1]: x\n\n  \t:: t\n    : zq\n'), /<span class="hljs-punctuation"> {4}:<\/span> zq/)
  const belowParagraph = highlight(': x\n- z\n\n  :: t\n  : zq\n')
  assert.match(belowParagraph, /<span class="hljs-punctuation"> {2}:<\/span> zq/)
  assert.doesNotMatch(belowParagraph, /hljs-bullet/)
})

test('the delimited script registers csv and tsv with the global hljs', () => {
  const context = createContext({})
  runInContext(readFileSync(hljsFile, 'utf8'), context)
  runInContext(readFileSync(join(grammarsDir, 'highlightjs', 'delimited.js'), 'utf8'), context)
  for (const language of ['csv', 'tsv']) {
    const html = runInContext(`hljs.highlight('a,"b"\\n1,2\\n', { language: '${language}' }).value`, context) as string
    assert.match(html, /<span class="hljs-/)
  }
})

test('the preview loads the carve grammar right after highlight.js', () => {
  const srcs = scriptSrcs(previewDocument('x', { nonce: 'n', cspSource: 'csp', assets }))
  assert.equal(srcs.indexOf('asset:hljsCarveJs'), srcs.indexOf('asset:hljsJs') + 1)
})

test('the preview loads the csv and tsv grammar right after the carve grammar', () => {
  const srcs = scriptSrcs(previewDocument('x', { nonce: 'n', cspSource: 'csp', assets }))
  assert.equal(srcs.indexOf('asset:hljsDelimitedJs'), srcs.indexOf('asset:hljsCarveJs') + 1)
})

test('the export loads the grammars, csv and tsv included, and table palette from the CDN', () => {
  const srcs = scriptSrcs(exportHtmlDocument('x'))
  const hljs = srcs.findIndex((s) => s.includes('/highlight.min.js'))
  assert.equal(srcs[hljs + 1], 'https://cdn.jsdelivr.net/npm/@markup-carve/carve-grammars@0.2.11/highlightjs/carve.js')
  assert.equal(srcs[hljs + 2], 'https://cdn.jsdelivr.net/npm/@markup-carve/carve-grammars@0.2.11/highlightjs/delimited.js')
  assert.match(exportHtmlDocument('x'), /carve-grammars@0.2.11\/shiki\/table-tokens\.css/)
  assert.match(exportHtmlDocument('x'), /setAttribute\('data-theme', colorScheme\?\.matches \? 'dark' : 'light'\)/)
  assert.match(exportHtmlDocument('x'), /@media \(prefers-color-scheme: dark\)[\s\S]*--carve-syntax-list: #f2cc60/)
  const dark = (JSON.parse(readFileSync(join(grammarsDir, 'themes', 'palette.json'), 'utf8')) as { dark: Record<string, string> }).dark
  const exported = exportHtmlDocument('x')
  for (const role of ['definition', 'list', 'task', 'language', 'muted']) {
    assert.ok(exported.includes(`--carve-syntax-${role}: ${dark[role]};`), role)
  }
  for (const role of ['Boundary', 'Header', 'Operator', 'Span', 'Continuation']) {
    assert.ok(exported.includes(`--carve-table-${role.toLowerCase()}: ${dark[`table${role}`]};`), role)
  }
})

test('the export CDN revision matches the installed carve-grammars package', () => {
  const lock = JSON.parse(readFileSync(join(process.cwd(), 'package-lock.json'), 'utf8')) as {
    packages: Record<string, { version?: string; resolved?: string }>
  }
  const packageEntry = lock.packages['node_modules/@markup-carve/carve-grammars']
  const installed = JSON.parse(readFileSync(join(grammarsDir, 'package.json'), 'utf8')) as { version: string }
  assert.equal(packageEntry.version, installed.version)
  assert.match(packageEntry.resolved ?? '', /registry\.npmjs\.org\/@markup-carve\/carve-grammars/)
  const revision = installed.version
  assert.equal(revision, '0.2.11')
  for (const src of scriptSrcs(exportHtmlDocument('x')).filter((s) => s.includes('/carve-grammars@'))) {
    assert.ok(src.includes(`@markup-carve/carve-grammars@${revision}/`), `${src} is not carve-grammars ${revision}`)
  }
})

test('the preview loads the table palette beside its highlight.js theme', () => {
  const html = previewDocument('x', { nonce: 'n', cspSource: 'csp', assets })
  assert.match(html, /href="asset:hljsTableCss"/)
  assert.match(html, /href="asset:hljsCarveCss"/)
})

test('a Carve table fence separates boundaries, headers, alignment, and spans', () => {
  const context = createContext({})
  runInContext(readFileSync(hljsFile, 'utf8'), context)
  runInContext(readFileSync(join(grammarsDir, 'highlightjs', 'carve.js'), 'utf8'), context)
  const html = runInContext("hljs.highlight('|= Stage |= Owner |\\n| Row | < |\\n|{?^} Top | Bottom |\\n|={<} Left | < |', { language: 'carve' }).value", context) as string
  assert.match(html, /hljs-table-boundary[^>]*>\|<\/span><span class="hljs-table-header">=/)
  assert.match(html, /hljs-table-boundary[^>]*>\|</)
  assert.match(html, /hljs-table-alignment[^>]*>\?\^</)
  assert.match(html, /hljs-table-header[^>]*>=<\/span><span class="hljs-attr">\{<\/span><span class="hljs-table-alignment">&lt;</)
  assert.match(html, /hljs-table-span[^>]*> &lt;</)
})
