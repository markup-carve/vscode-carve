/**
 * The include tier, driven against the INSTALLED server and the INSTALLED
 * engine rather than doubles.
 *
 * Both halves of this feature are things a stub would happily fake. A resolver
 * double cannot tell canonicalize-then-contain from a lexical `..` ban, and an
 * engine double cannot tell a real merge from a concatenation. So the
 * containment cases run through carve-lsp's own `fileSystemResolver` and the
 * merge through the engine's own `expandIncludes` - the two the extension
 * actually ships.
 */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve as resolvePath, sep } from 'node:path'
import { createRequire } from 'node:module'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import {
  expandForRender,
  IncludeCache,
  includeFindings,
  includeSummary,
  watchTargets,
  type Engine,
  type ServerResolver,
} from './include-expansion.js'
import { isRelativeDestination, rebaseChildDestinations, rebaseDestination } from './include-rebase.js'

const require = createRequire(import.meta.url)
const lspEntry = require.resolve('@markup-carve/carve-lsp/package.json')
const lspDist = join(dirname(lspEntry), 'dist')

async function serverResolverFactory(): Promise<(root: string) => ServerResolver> {
  const module = (await import(pathToFileURL(join(lspDist, 'include-path.js')).href)) as {
    fileSystemResolver: (root: string, opts?: unknown) => ServerResolver
  }
  return (root: string) => module.fileSystemResolver(root)
}

async function engine(): Promise<Engine> {
  return (await import('@markup-carve/carve')) as unknown as Engine
}

/** A book with a chapter beside it and a file deliberately outside the root. */
function book(parent: string, children: Record<string, string> = {}): { root: string; path: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'carve-includes-'))
  const root = join(dir, 'root')
  mkdirSync(join(root, 'chapters'), { recursive: true })
  writeFileSync(join(dir, 'outside.crv'), 'Outside the root.\n')
  writeFileSync(join(root, 'book.crv'), parent)
  for (const [name, source] of Object.entries(children)) {
    const target = join(root, name)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, source)
  }
  return { root, path: join(root, 'book.crv'), cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

async function expand(scene: { root: string; path: string }, extra?: { cache?: IncludeCache }) {
  const make = await serverResolverFactory()
  return expandForRender(await engine(), {
    source: readFileSync(scene.path, 'utf8'),
    sourcePath: scene.path,
    resolve: make(scene.root),
    ...(extra?.cache ? { cache: extra.cache } : {}),
  })
}

async function html(doc: unknown): Promise<string> {
  const { render } = await import('@markup-carve/carve')
  return render(doc as Parameters<typeof render>[0])
}

test('a child is merged into the document the preview renders', async () => {
  const scene = book('Parent.\n\n{{ chapters/one.crv }}\n', { 'chapters/one.crv': 'Child body.\n' })
  try {
    const result = await expand(scene)
    assert.match(await html(result.doc), /Child body\./)
    assert.equal(result.warnings.length, 0)
    assert.deepEqual(result.dependencies.map((d) => d.resolved), [true])
  } finally {
    scene.cleanup()
  }
})

test('a nested relative include resolves beside the file that holds it', async () => {
  // The engine names the including file in the request's `from`; the server
  // resolver reads it from the stack, so `two.crv` is found in chapters/.
  const scene = book('{{ chapters/one.crv }}\n', {
    'chapters/one.crv': 'One.\n\n{{ two.crv }}\n',
    'chapters/two.crv': 'Two, nested.\n',
  })
  try {
    const result = await expand(scene)
    assert.match(await html(result.doc), /Two, nested\./)
    assert.deepEqual(result.refusals, [])
    assert.deepEqual(result.dependencies.map((d) => d.resolved), [true, true])
  } finally {
    scene.cleanup()
  }
})

test('a target outside the containment root is refused, and says which class', async () => {
  const scene = book('{{ ../outside.crv }}\n')
  try {
    const result = await expand(scene)
    assert.deepEqual(result.refusals.map((r) => r.denial), ['outside-root'])
    // C2-N-061: 0.2 names the class in the parse code (was `include-unresolved`).
    assert.deepEqual(result.warnings.map((w) => w.rule), ['include-outside-root'])
    // I7: the class must not reach the rendered message, which would publish
    // host layout into a preview.
    assert.doesNotMatch(result.warnings[0]!.message, /outside-root/)
    assert.ok(!result.warnings[0]!.message.includes(scene.root))
  } finally {
    scene.cleanup()
  }
})

test('a target that does not exist is refused as not-found, not as an escape', async () => {
  const scene = book('{{ chapters/missing.crv }}\n')
  try {
    const result = await expand(scene)
    assert.deepEqual(result.refusals.map((r) => r.denial), ['not-found'])
  } finally {
    scene.cleanup()
  }
})

test('a dotdot path whose canonical target is inside the root resolves', async () => {
  // Canonicalize-then-contain, not a lexical ban: `../shared.crv` from a
  // chapter is an ordinary book layout.
  const scene = book('{{ chapters/one.crv }}\n', {
    'chapters/one.crv': '{{ ../shared.crv }}\n',
    'shared.crv': 'Shared glossary.\n',
  })
  try {
    const result = await expand(scene)
    assert.match(await html(result.doc), /Shared glossary\./)
    assert.deepEqual(result.refusals, [])
  } finally {
    scene.cleanup()
  }
})

test('a cycle is reported rather than expanded forever', async () => {
  const scene = book('{{ chapters/one.crv }}\n', { 'chapters/one.crv': '{{ ../book.crv }}\n' })
  try {
    const result = await expand(scene)
    assert.ok(result.warnings.some((w) => w.rule === 'include-cycle'), JSON.stringify(result.warnings))
  } finally {
    scene.cleanup()
  }
})

test('every target the render touched is watchable, refused ones included', async () => {
  // A watcher following only successful reads would never notice a missing
  // chapter being created - the case includes exist for.
  const scene = book('{{ chapters/one.crv }}\n\n{{ chapters/missing.crv }}\n', { 'chapters/one.crv': 'Body.\n' })
  try {
    const targets = watchTargets(await expand(scene))
    assert.ok(targets.includes(join(scene.root, 'chapters/one.crv')), targets.join(', '))
    assert.ok(targets.some((t) => t.endsWith('missing.crv')), targets.join(', '))
  } finally {
    scene.cleanup()
  }
})

test('an open child bypasses a cached disk version', async () => {
  const scene = book('{{ chapters/one.crv }}\n', { 'chapters/one.crv': 'Disk body.\n' })
  try {
    const make = await serverResolverFactory()
    const disk = make(scene.root)
    const cache = new IncludeCache()
    const input = { source: readFileSync(scene.path, 'utf8'), sourcePath: scene.path, cache }
    const first = expandForRender(await engine(), { ...input, resolve: disk })
    assert.match(await html(first.doc), /Disk body/)
    const open: ServerResolver = (includePath, context) => {
      const result = disk(includePath, context)
      return result.ok
        ? { ...result, source: 'Unsaved body.\n', bytes: 14, version: 'open:2' }
        : result
    }
    const second = expandForRender(await engine(), { ...input, resolve: open })
    assert.match(await html(second.doc), /Unsaved body/)
    assert.doesNotMatch(await html(second.doc), /Disk body/)
  } finally {
    scene.cleanup()
  }
})

test('the bytes READ are charged, and a target is never refused before reading', async () => {
  // PART 9 section 19 bounds the expanded OUTPUT and explicitly not the work: a
  // target is resolved before its size is known, so refusing before reading
  // contradicts the clause.
  const scene = book('{{ chapters/one.crv }}\n', { 'chapters/one.crv': 'abcdef\n' })
  try {
    assert.equal((await expand(scene)).chargedBytes, 7)
  } finally {
    scene.cleanup()
  }
})

test('a refusal summary names the class and the path', async () => {
  const scene = book('{{ ../outside.crv }}\n\n{{ chapters/missing.crv }}\n')
  try {
    const summary = includeSummary(await expand(scene))
    assert.match(summary!, /2 includes were not expanded\./)
    assert.match(summary!, /outside-root: \.\.\/outside\.crv/)
    assert.match(summary!, /not-found: chapters\/missing\.crv/)
  } finally {
    scene.cleanup()
  }
})

test('an include counts as expanded only when its content became part of the document', async () => {
  const children = { 'chapters/one.crv': '# One\n\nBody.\n', 'chapters/loop.crv': '{{ ../book.crv }}\n' }
  const cases: Array<[string, number, string[]]> = [
    ['{{ chapters/one.crv #absent }}\n', 1, []],
    ['{{ chapters/one.crv @lines:90-99 }}\n', 1, []],
    ['{{ chapters/one.crv @bogus:1 }}\n', 1, []],
    ['{{ chapters/loop.crv }}\n', 1, ['chapters/loop.crv']],
    ['{{ chapters/one.crv @lines:2-2 }}\n', 0, ['chapters/one.crv']],
    ['{{ chapters/one.crv }}\n\n{{ chapters/one.crv #absent }}\n', 1, ['chapters/one.crv']],
  ]
  for (const [source, unexpanded, files] of cases) {
    const scene = book(source, children)
    try {
      const result = await expand(scene)
      assert.equal(result.unexpanded, unexpanded, source)
      assert.deepEqual(result.expandedFiles, files.map((name) => join(scene.root, name)), source)
      const summary = includeSummary(result)
      if (unexpanded === 0) assert.equal(summary, null)
      else assert.match(summary!, /^Carve: 1 include was not expanded\. \S/)
    } finally {
      scene.cleanup()
    }
  }
})

test('a long list of include warnings is cut short and counted', () => {
  const warnings = ['a', 'b', 'c', 'd', 'e', 'e'].map((message) => ({ rule: 'include-section', message }))
  assert.deepEqual(includeFindings(warnings), ['a', 'b', 'c', '2 more include warnings.'])
})

test('no refusal produces no summary, so nothing is reported that did not happen', async () => {
  const scene = book('{{ chapters/one.crv }}\n', { 'chapters/one.crv': 'Body.\n' })
  try {
    assert.equal(includeSummary(await expand(scene)), null)
  } finally {
    scene.cleanup()
  }
})

test("a child's relative destinations are rebased against the child", async () => {
  const scene = book('{{ chapters/one.crv }}\n', {
    'chapters/one.crv': 'See [it](figures/one.png) and ![i](figures/one.png).\n',
  })
  try {
    const result = await expand(scene)
    const out = await html(result.doc)
    assert.match(out, /href="chapters\/figures\/one\.png"/)
    assert.match(out, /src="chapters\/figures\/one\.png"/)
    assert.equal(result.rebased, 2)
  } finally {
    scene.cleanup()
  }
})

test("the parent's own destinations are left alone", async () => {
  const scene = book('[top](figures/top.png)\n\n{{ chapters/one.crv }}\n', { 'chapters/one.crv': 'Body.\n' })
  try {
    const result = await expand(scene)
    assert.match(await html(result.doc), /href="figures\/top\.png"/)
    assert.equal(result.rebased, 0)
  } finally {
    scene.cleanup()
  }
})

test('only genuinely relative destinations are rebased', () => {
  for (const kept of ['https://example.com/a.png', 'mailto:someone@example.invalid', '/root.png', '//cdn/x.png', '#anchor']) {
    assert.equal(isRelativeDestination(kept), false, kept)
    assert.equal(rebaseDestination(kept, '/r/chapters/one.crv', '/r/book.crv'), kept)
  }
  assert.equal(isRelativeDestination('figures/one.png'), true)
})

test('a query and a fragment survive the rebase', () => {
  assert.equal(
    rebaseDestination('figures/one.png?v=1#fig-1', '/r/chapters/one.crv', '/r/book.crv'),
    'chapters/figures/one.png?v=1#fig-1',
  )
})

test('a dotdot in the child is resolved, not carried over verbatim', () => {
  // The child means /r/assets/x.png, which the parent writes without a dotdot.
  assert.equal(rebaseDestination('../assets/x.png', '/r/chapters/one.crv', '/r/book.crv'), 'assets/x.png')
})

test('a destination that really does escape the parent folder keeps a dotdot', () => {
  assert.equal(rebaseDestination('../../assets/x.png', '/r/chapters/one.crv', '/r/book.crv'), '../assets/x.png')
})

test('a directory link still names the same directory after the rebase', () => {
  const rebase = (destination: string): string => rebaseDestination(destination, '/book/ch/one.crv', '/book/root.crv')
  const cases: Record<string, string> = {
    '../': './', '..': './', './': 'ch/', '.': 'ch/', 'sub/': 'ch/sub/', '../ch/': 'ch/', '../../': '../',
    '../?a=1#b': './?a=1#b', './#top': 'ch/#top', 'sub/?a=1': 'ch/sub/?a=1', '../../book': '../book',
    '../a:b.png': './a:b.png', '../a:b/': './a:b/',
  }
  for (const [written, expected] of Object.entries(cases)) {
    assert.equal(rebase(written), expected, written)
    // The oracle: both spellings are one URL.
    assert.equal(new URL(expected, 'file:///book/root.crv').href, new URL(written, 'file:///book/ch/one.crv').href, written)
  }
})

test('a folder name is escaped where it enters a destination', () => {
  assert.equal(rebaseDestination('a%20b.png', '/r/part #1/one.crv', '/r/book.crv'), 'part%20%231/a%20b.png')
  assert.equal(rebaseDestination('../part 1/a.png', '/r/part 1/one.crv', '/r/book.crv'), 'part 1/a.png')
  if (sep === '/') assert.equal(rebaseDestination('a.png', '/r/a\\b\tc/one.crv', '/r/book.crv'), 'a%5Cb%09c/a.png')
})

test('a node inherits its ancestor file, so a nested destination still moves', () => {
  const link = { type: 'link', href: 'figures/one.png', children: [] as unknown[] }
  const doc = {
    type: 'document',
    children: [{ type: 'paragraph', pos: { file: '/r/chapters/one.crv' }, children: [link] }],
  }
  assert.equal(rebaseChildDestinations(doc, '/r/book.crv'), 1)
  assert.equal(link.href, 'chapters/figures/one.png')
})

test('the cache serves a child again and drops it when the file changes', async () => {
  const scene = book('{{ chapters/one.crv }}\n', { 'chapters/one.crv': 'First.\n' })
  try {
    const cache = new IncludeCache()
    await expand(scene, { cache })
    assert.equal(cache.size, 1)
    const child = join(scene.root, 'chapters/one.crv')
    assert.equal(cache.get(child), 'First.\n')
    // Keyed on mtime, so an edit made outside the editor cannot be served stale.
    const later = new Date(Date.now() + 5000)
    utimesSync(child, later, later)
    assert.equal(cache.get(child), undefined)
  } finally {
    scene.cleanup()
  }
})

test('a cache entry for a file that cannot be stat-ed is not kept', () => {
  const cache = new IncludeCache()
  cache.set(join(tmpdir(), 'carve-includes-nonexistent-file.crv'), 'x')
  assert.equal(cache.size, 0)
})
