import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { MAX_BUNDLE_CANDIDATES, buildBundle, bundleDirectory, bundleIsIncomplete, bundlePath, bundleSummary, layoutRoot, writeBundle, type IncludeWalk } from './bundle.js'
import type { ServerResolver } from './include-expansion.js'
import { carveInitializationOptions } from './includes.js'
import { assertLinearGrowth } from './growth.test.helper.js'

const here = dirname(fileURLToPath(import.meta.url))
// Compiled test runs from dist/; the project root is one level up.
const projectRoot = dirname(here)

const include = (path: string, file: string, children: unknown[] = []) => ({ type: 'include', path, file, children })
/** A walk that expanded `children` and read `sources`. */
const walked = (children: unknown[], sources: Record<string, string>, rest: Partial<IncludeWalk> = {}): IncludeWalk =>
  ({ expanded: { type: 'document', children }, sources: new Map(Object.entries(sources)), dependencies: [], ...rest })

test('a target inside the root becomes a path inside the bundle', () => {
  assert.equal(bundlePath('/book', '/book/chapters/one.crv'), 'chapters/one.crv')
  assert.equal(bundlePath('/book', '/book/root.crv'), 'root.crv')
})

test('a target outside the root is refused rather than escaping the bundle', () => {
  assert.equal(bundlePath('/book', '/outside/secret.crv'), null)
  assert.equal(bundlePath('/book', '/book'), null, 'the root itself is not a file to copy')
  assert.equal(bundlePath('/book', '/booktown/root.crv'), null, 'a prefix match is not containment')
  assert.equal(bundlePath('/book', '/book/..notes/one.crv'), '..notes/one.crv', 'a name starting with two dots is not an escape')
})

test('the bundle carries the document and every file it read', () => {
  const bundle = buildBundle({
    documentPath: '/book/root.crv',
    source: 'Root\n\n{{ chapters/one.crv }}\n',
    includeRoot: '/book',
    walk: walked(
      [include('chapters/one.crv', '/book/chapters/one.crv', [include('../shared/glossary.crv', '/book/shared/glossary.crv')])],
      { '/book/chapters/one.crv': '# One\n', '/book/shared/glossary.crv': 'Terms\n' },
      { dependencies: [{ id: '/book/chapters/one.crv', resolved: true }, { id: '/book/shared/glossary.crv', resolved: true }] },
    ),
  })!
  assert.deepEqual(bundle.files.map((file) => file.path), ['root.crv', 'chapters/one.crv', 'shared/glossary.crv'])
  assert.equal(bundle.files[0]?.source, 'Root\n\n{{ chapters/one.crv }}\n')
  assert.match(bundle.files[0]?.source ?? '', /\{\{/, 'a bundle keeps the directives; merging them is what flattening does')
  assert.deepEqual(bundle.missing, [])
  assert.deepEqual(bundle.unused, [])
})

test('a target that could not be read is named, not silently dropped', () => {
  const bundle = buildBundle({
    documentPath: '/book/root.crv',
    source: 'Root\n',
    includeRoot: '/book',
    walk: walked([], {}, { dependencies: [{ id: 'chapters/gone.crv', resolved: false }, { id: '../outside.crv', resolved: false }] }),
  })!
  assert.deepEqual(bundle.files.map((file) => file.path), ['root.crv'])
  assert.deepEqual(bundle.missing, ['chapters/gone.crv', '../outside.crv'])
})

test('a file the walk reached twice is written once', () => {
  const bundle = buildBundle({
    documentPath: '/book/root.crv',
    source: 'Root\n',
    includeRoot: '/book',
    walk: walked([include('shared.crv', '/book/shared.crv'), include('./shared.crv', '/book/shared.crv')], { '/book/shared.crv': 'S\n' }),
  })!
  assert.deepEqual(bundle.files.map((file) => file.path), ['root.crv', 'shared.crv'])
})

test('a document outside the containment root contributes no file', () => {
  const bundle = buildBundle({
    documentPath: '/book/root.crv',
    source: 'Root\n',
    includeRoot: '/book',
    walk: walked([include('../elsewhere/leak.crv', '/elsewhere/leak.crv')], { '/elsewhere/leak.crv': 'secret\n' }),
  })!
  assert.deepEqual(bundle.files.map((file) => file.path), ['root.crv'])
})

test('a document outside the include root widens the layout to the nearest folder holding both', () => {
  assert.equal(layoutRoot('/book', ['/book/chapters/one.crv']), '/book')
  assert.equal(layoutRoot('/srv/book/examples', ['/srv/book/root.crv']), '/srv/book')
  const bundle = buildBundle({
    documentPath: '/srv/book/root.crv',
    source: 'Root\n',
    includeRoot: '/srv/book/examples',
    walk: walked(
      [include('examples/demo.crv', '/srv/book/examples/demo.crv'), include('private.crv', '/srv/book/private.crv')],
      { '/srv/book/examples/demo.crv': 'D\n', '/srv/book/private.crv': 'secret\n' },
    ),
  })!
  assert.deepEqual(bundle.files.map((file) => file.path), ['root.crv', 'examples/demo.crv'], 'the include root still decides what is copied')
})

test('no bundle is built when no folder holds both paths', () => {
  assert.equal(buildBundle({ documentPath: '/', source: '', includeRoot: '/book', walk: walked([], {}) }), null)
})

test('two files a symlink puts at one path are reported', () => {
  const bundle = buildBundle({
    documentPath: '/book/root.crv',
    source: 'Root\n',
    includeRoot: '/book',
    walk: walked(
      [include('x.crv', '/book/x.crv'), include('link/one.crv', '/book/tree/real/one.crv', [include('../x.crv', '/book/tree/x.crv')])],
      { '/book/x.crv': 'X\n', '/book/tree/real/one.crv': 'One\n', '/book/tree/x.crv': 'Other\n' },
    ),
  })!
  assert.deepEqual(bundle.files.map((file) => [file.path, file.source]), [['root.crv', 'Root\n'], ['x.crv', 'X\n'], ['link/one.crv', 'One\n']])
  assert.deepEqual(bundle.findings, ['Symlinks make x.crv clash with another file, so it is not in the bundle.'])
})

test('a file a symlink puts below another file is reported instead of failing the export', () => {
  const bundle = buildBundle({
    documentPath: '/book/root.crv',
    source: 'Root\n',
    includeRoot: '/book',
    walk: walked(
      [include('notes', '/book/notes'), include('link/one.crv', '/book/tree/real/one.crv', [include('../notes/two.crv', '/book/tree/notes/two.crv')])],
      { '/book/notes': 'N\n', '/book/tree/real/one.crv': 'One\n', '/book/tree/notes/two.crv': 'Two\n' },
      { dependencies: [{ id: '/book/tree/notes/two.crv', resolved: true }] },
    ),
  })!
  assert.deepEqual(bundle.files.map((file) => file.path), ['root.crv', 'notes', 'link/one.crv'])
  assert.deepEqual(bundle.unused, [])
  assert.deepEqual(bundle.findings, ['Symlinks make notes/two.crv clash with another file, so it is not in the bundle.'])
})

test('a file is not overwritten by one whose name differs only in case', async () => {
  const disk = new Map<string, string>()
  const planned = { files: [{ path: 'x.crv', id: '/book/x.crv', source: 'First\n' }, { path: 'X.crv', id: '/book/real/X.crv', source: 'Second\n' }, { path: 'x.CRV', id: '/book/x.CRV', source: 'First\n' }], missing: [], unused: [], findings: [], relinked: 0 }
  const written = await writeBundle(
    planned,
    (file) => disk.has(file.toLowerCase()),
    async (file) => { disk.set(file.path.toLowerCase(), file.source) },
  )
  assert.deepEqual([...disk.values()], ['First\n'])
  assert.deepEqual(written.files.map((file) => file.path), ['x.crv'])
  assert.deepEqual(written.findings, ['Symlinks make X.crv clash with another file, so it is not in the bundle.'])
})

test('two files with the same text whose names differ only in case are reported', async () => {
  const bundle = buildBundle({
    documentPath: '/book/root.crv',
    source: 'Root\n',
    includeRoot: '/book',
    walk: walked(
      [include('x.crv', '/book/a/one.crv'), include('X.crv', '/book/b/two.crv')],
      { '/book/a/one.crv': 'Same\n', '/book/b/two.crv': 'Same\n' },
    ),
  })!
  const disk = new Set<string>()
  const written = await writeBundle(bundle, (file) => disk.has(file.toLowerCase()), async (file) => { disk.add(file.path.toLowerCase()) })
  assert.deepEqual(written.files.map((file) => file.path), ['root.crv', 'x.crv'])
  assert.deepEqual(written.findings, ['Symlinks make X.crv clash with another file, so it is not in the bundle.'])
})

test('a bundle of many files is laid out in linear time', () => {
  assertLinearGrowth((n) => {
    const names = Array.from({ length: n }, (_, i) => `f${i}.crv`)
    const bundle = buildBundle({
      documentPath: '/book/root.crv',
      source: 'Root\n',
      includeRoot: '/book',
      walk: walked(names.map((name) => include(name, `/book/${name}`)), Object.fromEntries(names.map((name) => [`/book/${name}`, 'x\n']))),
    })!
    assert.equal(bundle.files.length, n + 1)
  }, 20_000)
})

test('a directive that climbs above the include root and back stays inside the bundle', () => {
  const bundle = buildBundle({
    documentPath: '/p/book/root.crv',
    source: '{{ two.crv }}\n\n{{ ../book/two.crv }}\n',
    includeRoot: '/p/book',
    walk: walked([include('two.crv', '/p/book/two.crv'), include('../book/two.crv', '/p/book/two.crv')], { '/p/book/two.crv': 'Two\n' }),
  })!
  assert.deepEqual(bundle.files.map((file) => file.path), ['book/root.crv', 'book/two.crv'])
})

test('a file that was read for a failed include is reported, not counted', () => {
  const bundle = buildBundle({
    documentPath: '/book/root.crv',
    source: 'Root\n',
    includeRoot: '/book',
    walk: walked([], { '/book/one.crv': 'One\n' }, {
      dependencies: [{ id: '/book/one.crv', resolved: true }],
      warnings: [{ rule: 'include-section', message: 'No such section.' }, { rule: 'include-not-found', message: 'Listed as missing.' }],
    }),
  })!
  assert.equal(bundleIsIncomplete(bundle), true)
  assert.equal(
    bundleSummary(bundle, 'root.bundle'),
    'Bundled 1 file into root.bundle. Directives are kept, so the bundle is still a set of documents. 1 file was read but adds nothing to the document and is not in it: one.crv. No such section.',
  )
})

test('the bundle folder lands beside the document, stepping over names in use', () => {
  assert.equal(bundleDirectory('/book/root.crv', () => false), join('/book', 'root.bundle'))
  assert.equal(bundleDirectory('/book/root.crv', (c) => c === join('/book', 'root.bundle')), join('/book', 'root.bundle-2'))
})

test('an exhausted name space refuses rather than looping', () => {
  let asked = 0
  assert.equal(bundleDirectory('/book/root.crv', () => { asked++; return true }), null)
  assert.equal(asked, MAX_BUNDLE_CANDIDATES)
})

test('the summary says what is in the bundle and what is missing from it', () => {
  const empty = { files: [{ path: 'root.crv', id: '/book/root.crv', source: '' }], missing: [], unused: [], findings: [], relinked: 0 }
  assert.equal(bundleSummary(empty, 'root.bundle'), 'Bundled 1 file into root.bundle. Directives are kept, so the bundle is still a set of documents.')
  const lossy = { files: [{ path: 'root.crv', id: '/book/root.crv', source: '' }, { path: 'a.crv', id: '/book/a.crv', source: '' }], missing: ['a.crv', 'b.crv', 'c.crv', 'd.crv'], unused: [], findings: [], relinked: 0 }
  assert.equal(
    bundleSummary(lossy, 'root.bundle'),
    'Bundled 2 files into root.bundle. Directives are kept, so the bundle is still a set of documents. 4 includes could not be read and are not in it: a.crv, b.crv, c.crv, and 1 more.',
  )
})

/*
 * The contract half. Everything above asserts the shape of a value; only these
 * drive the walk inside the language server this extension actually installs,
 * which is the one check that cannot lie about whether the surface the bundle
 * command reaches for is still there. Addressed by path because carve-lsp
 * exports only its analyzer, the same assumption src/paths.ts makes.
 */
const lspDist = join(projectRoot, 'node_modules', '@markup-carve', 'carve-lsp', 'dist')
const importLsp = async (file: string): Promise<Record<string, Function>> =>
  (await import(pathToFileURL(join(lspDist, file)).href)) as Record<string, Function>

test('the installed language server still exposes the walk the bundle reaches for', async () => {
  const includes = await importLsp('includes.js')
  assert.equal(typeof includes.resolveIncludes, 'function', 'carve-lsp no longer exports resolveIncludes')
})

test('the installed server walk has no expanded document to flatten', async () => {
  // Why this repo bundles rather than flattens. The walk reports the child
  // SOURCES; merging them is the engine's expansion pass, and the engine pinned
  // here has none (issue 198). Producing a flattened document from these values would
  // mean reimplementing section 19's merge - heading clamps, id renames, budgets.
  const includes = await importLsp('includes.js')
  const resolution = includes.resolveIncludes!('Hi\n') as Record<string, unknown>
  assert.deepEqual(Object.keys(resolution).sort(), ['bytes', 'dependencies', 'documents', 'suppressedWarnings', 'warnings'])
  for (const key of ['doc', 'ast', 'document']) {
    assert.equal(key in resolution, false, `resolveIncludes gained a "${key}" - flattening may now be reachable here`)
  }
})

test('the walk the bundle runs reaches a nested child and refuses one outside the root', async () => {
  const root = mkdtempSync(join(tmpdir(), 'carve-bundle-'))
  const outside = mkdtempSync(join(tmpdir(), 'carve-outside-'))
  try {
    mkdirSync(join(root, 'chapters'))
    // Distinctive on purpose: the word "secret" also appears in the DIRECTIVE
    // the root document writes, and that directive is legitimately in the
    // bundle, so matching on it would pass while a leak went unnoticed.
    writeFileSync(join(outside, 'secret.crv'), 'CLASSIFIED-PAYLOAD\n')
    writeFileSync(join(root, 'chapters', 'deep.crv'), 'Deep body.\n')
    writeFileSync(join(root, 'chapters', 'one.crv'), '# One\n\n{{ deep.crv }}\n')
    const source = `Root\n\n{{ chapters/one.crv }}\n\n{{ ${join(outside, 'secret.crv')} }}\n`
    const documentPath = join(root, 'book.crv')
    writeFileSync(documentPath, source)

    const settings = await importLsp('include-settings.js')
    const includes = await importLsp('includes.js')
    const sent = carveInitializationOptions({ formatter: 'conservative', includes: {}, workspaceTrusted: true })
    const options = settings.includeOptionsFor!({
      uri: pathToFileURL(documentPath).href,
      settings: settings.readIncludeSettings!(sent),
      workspaceTrusted: settings.readWorkspaceTrusted!(sent),
      workspaceRoots: [root],
    }) as { includeRoot: string; resolver: ServerResolver } | undefined
    assert.ok(options, 'the gate stayed closed on the payload the bundle command sends')

    const sources = new Map<string, string>()
    const resolver: ServerResolver = (target, ctx) => {
      const result = options.resolver(target, ctx)
      if (result.ok) sources.set(result.id, result.source)
      return result
    }
    const walk = includes.resolveIncludes!(source, { ...options, resolver }) as Omit<IncludeWalk, 'sources'>
    const bundle = buildBundle({ documentPath, source, includeRoot: options.includeRoot, walk: { ...walk, sources } })!
    assert.deepEqual(bundle.files.map((file) => file.path).sort(), ['book.crv', 'chapters/deep.crv', 'chapters/one.crv'])
    assert.equal(bundle.missing.length, 1, 'the target outside the root is reported')
    assert.doesNotMatch(JSON.stringify(bundle.files), /CLASSIFIED-PAYLOAD/, 'nothing from outside the root reaches the bundle')
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})
