/**
 * Export a document together with every file it includes.
 *
 * Deliberately NOT flattening, which is a separate command (issue 198).
 * Flattening merges the children into one document; a bundle copies them,
 * directives intact. The include WALK the language server already performs
 * reports every target it touched, resolved and attempted alike, so the file
 * list is a value handed over rather than something to compute.
 *
 * It is also the right shape for "send it to a colleague who will keep editing
 * it": the directives survive, so the recipient gets a document that is still a
 * document rather than one long file.
 *
 * Kept free of `vscode` imports, like `./includes.js`, so it can be driven
 * against the installed language server's own walk in a test.
 */
import path from 'node:path'
import { includeFindings } from './include-expansion.js'

/** Names listed before a miss report stops enumerating. */
export const MISSING_SHOWN = 3

/** A target the walk touched, resolved or not. */
export interface WalkedDependency {
  id: string
  resolved: boolean
}

export interface IncludeWalk {
  /** The expanded document. Each include node that was expanded has the `file` it read and `children`. */
  expanded?: unknown
  /** The text of every file the walk read, by canonical path. */
  sources: ReadonlyMap<string, string>
  dependencies: readonly WalkedDependency[]
  warnings?: ReadonlyArray<{ rule: string; message: string }>
}

export interface BundleInput {
  /** Absolute path of the document being bundled, as it was opened. */
  documentPath: string
  /** Its canonical path, which is how the walk names it; the opened path when they are the same. */
  documentId?: string
  source: string
  /**
   * Containment root the walk ran under, as the SERVER'S gate decided it - not
   * a root derived again here. Two answers to that question is one answer too
   * many when the question is what a document may read.
   */
  includeRoot: string
  walk: IncludeWalk
}

export interface BundleFile {
  /** Path inside the bundle, relative to its root, always `/`-separated. */
  path: string
  /** Canonical path of the file it is a copy of. */
  id: string
  source: string
}

export interface Bundle {
  files: BundleFile[]
  /** Targets the walk could not read; they have no bytes to copy. */
  missing: string[]
  /** Files the walk read without using any of them, so they are not copied. */
  unused: string[]
  /** The engine's messages about includes that failed after their file was read. */
  findings: string[]
  /** How many absolute include paths were rewritten to reach the copy in the bundle. */
  relinked: number
}

/**
 * `target` relative to `root`, or null when it is not inside it.
 *
 * The walk cannot hand back a target outside the root - containment is the
 * resolver's job and it does it by canonical path. This is here so that if one
 * ever did, the file is dropped instead of being written outside the bundle
 * directory by a `..` in its relative path.
 */
export function bundlePath(root: string, target: string): string | null {
  const relative = path.relative(root, target)
  if (relative === '' || relative.split(path.sep)[0] === '..' || path.isAbsolute(relative)) return null
  return relative.split(path.sep).join('/')
}

/**
 * The folder a bundle is laid out from: the include root, or its nearest parent
 * that also holds every one of `places`. Null when no folder holds them all, as
 * on two Windows drives.
 */
export function layoutRoot(includeRoot: string, places: readonly string[]): string | null {
  for (let root = includeRoot; ; root = path.dirname(root)) {
    if (places.every((place) => bundlePath(root, place) !== null)) return root
    if (root === path.dirname(root)) return null
  }
}

/** The highest folder a directive written in `folder` passes through, as `../book` does from inside `book`. */
function highestFolder(folder: string, target: string): string {
  let at = folder
  let top = folder
  for (const step of target.split(path.sep === '/' ? '/' : /[\\/]/)) {
    at = path.join(at, step)
    if (at.length < top.length) top = at
  }
  return top
}

/** An absolute include path, by the directive's byte range in the file at `from`. */
interface AbsoluteLink { from: string; path: string; start?: number; end?: number }

/**
 * Every expanded include in the file at `from`: the file it read, the place its
 * directive points to and the highest folder on the way there.
 */
function* expandedIncludes(value: unknown, from: string): Generator<{ place: string; id: string; top: string; link?: AbsoluteLink }> {
  if (Array.isArray(value)) {
    for (const item of value) yield* expandedIncludes(item, from)
    return
  }
  if (!value || typeof value !== 'object') return
  const node = value as { type?: string; path?: string; file?: string; children?: unknown; pos?: { startOffset: number; endOffset: number } }
  const folder = path.dirname(from)
  let inner = from
  if (node.type === 'include' && node.children !== undefined && node.file !== undefined && node.path !== undefined) {
    const absolute = path.isAbsolute(node.path)
    const place = absolute ? node.file : path.resolve(folder, node.path)
    yield {
      place,
      id: node.file,
      top: absolute ? path.dirname(place) : highestFolder(folder, node.path),
      ...(absolute ? { link: { from, path: node.path, start: node.pos?.startOffset, end: node.pos?.endOffset } } : {}),
    }
    inner = place
  }
  for (const [key, child] of Object.entries(node)) if (key !== 'pos' && key !== 'attrs') yield* expandedIncludes(child, inner)
}

/** The opening of a directive at the start of a line, behind quote marks, and its path in each spelling (C2-B-202). */
const INCLUDE_PATH = /(?:^|[\r\n])[ \t>]*\{\{ +(?:"((?:[^"\\\r\n]|\\[^\r\n])+)"|“([^”\r\n]+)”|([^ #@}"“\r\n]+))/g

/** `directive` with its absolute path written as `relative`, or null when the path is not found in it. */
function relinked(directive: string, absolute: string, relative: string): string | null {
  for (const match of directive.matchAll(INCLUDE_PATH)) {
    const [opening, quoted, curly, bare] = match
    if ((quoted?.replace(/\\([!-/:-@[-`{-~])/g, '$1') ?? curly ?? bare) !== absolute) continue
    const end = match.index + opening.length
    const written = bare !== undefined && !/^\$|[ #@}"“]/.test(relative) ? relative : `"${relative.replace(/["\\]/g, '\\$&')}"`
    return directive.slice(0, end - (bare ?? quoted ?? curly).length - (bare === undefined ? 2 : 0)) + written + directive.slice(end)
  }
  return null
}

/** The text of a file with its absolute include paths replaced, and the paths that could not be. */
function relink(source: string, links: ReadonlyMap<number | undefined, AbsoluteLink & { relative: string }>): { source: string; kept: string[] } {
  const bytes = Buffer.from(source)
  const kept: string[] = []
  const parts: string[] = []
  let at = 0
  for (const link of [...links.values()].sort((a, b) => (a.start ?? 0) - (b.start ?? 0))) {
    const text = link.start === undefined || link.start < at ? null
      : relinked(bytes.toString('utf8', link.start, link.end), link.path, link.relative)
    if (text === null) {
      kept.push(link.path)
      continue
    }
    parts.push(bytes.toString('utf8', at, link.start), text)
    at = link.end!
  }
  return { source: parts.join('') + bytes.toString('utf8', at), kept }
}

/**
 * The document and every file it reached, ready to be written out; null when no
 * layout holds them all.
 *
 * A file goes where its directive points, not to its canonical path: through a
 * symlink the two differ, and the bundle holds no symlinks. An absolute path
 * would still lead to the original, so it is written relative to its file.
 */
export function buildBundle(input: BundleInput): Bundle | null {
  const { documentPath, includeRoot, walk } = input
  const documentId = input.documentId ?? documentPath
  const entry = bundlePath(includeRoot, documentPath) === null ? documentId : documentPath
  const placed = new Map<string, { id: string; source: string }>()
  const folders = new Set<string>()
  const clashes = new Set<string>()
  const used = new Set<string>([documentId])
  const tops = new Set([path.dirname(entry)])
  /** Whether `id` stands at `place` afterwards. A path is also taken as a folder of a file, or below a file. */
  const put = (place: string, id: string, source: string): boolean => {
    const there = placed.get(place)
    if (there) return there.id === id
    const above: string[] = []
    for (let at = path.dirname(place); at !== path.dirname(at) && !folders.has(at); at = path.dirname(at)) above.push(at)
    if (folders.has(place) || above.some((folder) => placed.has(folder))) return false
    for (const folder of above) folders.add(folder)
    placed.set(place, { id, source })
    return true
  }
  put(entry, documentId, input.source)
  const links = new Map<string, Map<number | undefined, AbsoluteLink & { relative: string }>>()
  for (const { place, id, top, link } of expandedIncludes(walk.expanded, entry)) {
    const source = walk.sources.get(id)
    if (source === undefined || bundlePath(includeRoot, id) === null) continue
    used.add(id)
    if (!put(place, id, source)) {
      clashes.add(place)
      continue
    }
    tops.add(top)
    if (!link) continue
    const inFile = links.get(link.from) ?? new Map()
    const relative = path.relative(path.dirname(link.from), place).split(path.sep).join('/')
    links.set(link.from, inFile.set(link.start, { ...link, relative }))
  }
  const root = layoutRoot(includeRoot, [...placed.keys(), ...[...tops].map((top) => path.join(top, 'file'))])
  if (root === null) return null
  const absolute: string[] = []
  let relinks = 0
  for (const [place, inFile] of links) {
    const file = placed.get(place)
    if (!file) continue
    const result = relink(file.source, inFile)
    file.source = result.source
    relinks += inFile.size - result.kept.length
    for (const kept of result.kept) absolute.push(`The include ${kept} in ${bundlePath(root, place)} still points to the original file.`)
  }
  const unused = walk.dependencies
    .filter((dependency) => dependency.resolved && !used.has(dependency.id))
    .map((dependency) => bundlePath(root, dependency.id) ?? dependency.id)
  return {
    files: [...placed].map(([place, file]) => ({ path: bundlePath(root, place)!, ...file })),
    missing: walk.dependencies.filter((dependency) => !dependency.resolved).map((dependency) => dependency.id),
    unused: [...new Set(unused)],
    findings: [
      ...absolute,
      ...[...clashes].map((place) => clashFinding(bundlePath(root, place) ?? place)),
      ...includeFindings(walk.warnings ?? []),
    ],
    relinked: relinks,
  }
}

function clashFinding(place: string): string {
  return `Symlinks make ${place} clash with another file, so it is not in the bundle.`
}

/**
 * Write the bundle into its new folder and return what is in it. A file that is
 * already there was written a moment ago under a name that differs only in case.
 */
export async function writeBundle(
  bundle: Bundle,
  exists: (file: string) => boolean,
  write: (file: BundleFile) => PromiseLike<void>,
): Promise<Bundle> {
  const files: BundleFile[] = []
  const findings = [...bundle.findings]
  for (const file of bundle.files) {
    if (exists(file.path)) {
      // The same file under another spelling of its name loses nothing.
      const same = files.some((other) => other.source === file.source
        && other.path.toLowerCase() === file.path.toLowerCase() && other.id.toLowerCase() === file.id.toLowerCase())
      if (!same) findings.unshift(clashFinding(file.path))
      continue
    }
    await write(file)
    files.push(file)
  }
  return { ...bundle, files, findings }
}

/**
 * A free directory for the bundle of `documentPath`, or null when the names are
 * all taken.
 *
 * Derived from the document's own path rather than typed, so the destination
 * cannot be steered somewhere else and there is no empty string to resolve
 * against the process working directory.
 */
export const MAX_BUNDLE_CANDIDATES = 100

export function bundleDirectory(documentPath: string, exists: (candidate: string) => boolean): string | null {
  const directory = path.dirname(documentPath)
  const stem = path.basename(documentPath).replace(/\.[^.]+$/, '')
  for (let n = 1; n <= MAX_BUNDLE_CANDIDATES; n++) {
    const candidate = path.join(directory, n === 1 ? `${stem}.bundle` : `${stem}.bundle-${n}`)
    if (!exists(candidate)) return candidate
  }
  return null
}

function count(n: number, noun: string): string { return `${n} ${noun}${n === 1 ? '' : 's'}` }

/**
 * One line telling the reader what they got and what they did not.
 *
 * A target that failed to resolve has no bytes to copy, so it is named rather
 * than silently dropped: a bundle quietly missing a chapter looks exactly like
 * a bundle that never needed it.
 */
export function bundleSummary(bundle: Bundle, destination: string): string {
  const parts = [`Bundled ${count(bundle.files.length, 'file')} into ${destination}.`, 'Directives are kept, so the bundle is still a set of documents.']
  const { missing, unused, findings, relinked } = bundle
  if (relinked > 0) parts.push(`${count(relinked, 'absolute include path')} ${relinked === 1 ? 'is' : 'are'} written relative to the file that holds ${relinked === 1 ? 'it' : 'them'}.`)
  if (missing.length > 0) {
    parts.push(`${count(missing.length, 'include')} could not be read and ${missing.length === 1 ? 'is' : 'are'} not in it: ${listed(missing)}.`)
  }
  if (unused.length > 0) {
    parts.push(`${count(unused.length, 'file')} ${unused.length === 1 ? 'was read but adds nothing to the document and is' : 'were read but add nothing to the document and are'} not in it: ${listed(unused)}.`)
  }
  parts.push(...findings)
  return parts.join(' ')
}

/** Whether something the document asked for is not in the bundle. */
export function bundleIsIncomplete(bundle: Bundle): boolean {
  return bundle.missing.length + bundle.unused.length + bundle.findings.length > 0
}

function listed(names: readonly string[]): string {
  const rest = names.length - MISSING_SHOWN
  return `${names.slice(0, MISSING_SHOWN).join(', ')}${rest > 0 ? `, and ${rest} more` : ''}`
}
