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

/** Every expanded include in `value`, each with the folder its directive is resolved from. */
function* expandedIncludes(value: unknown, folder: string): Generator<{ place: string; id: string }> {
  if (Array.isArray(value)) {
    for (const item of value) yield* expandedIncludes(item, folder)
    return
  }
  if (!value || typeof value !== 'object') return
  const node = value as { type?: string; path?: string; file?: string; children?: unknown }
  let inner = folder
  if (node.type === 'include' && node.children !== undefined && node.file !== undefined && node.path !== undefined) {
    const place = path.isAbsolute(node.path) ? node.file : path.resolve(folder, node.path)
    yield { place, id: node.file }
    inner = path.dirname(place)
  }
  for (const [key, child] of Object.entries(node)) if (key !== 'pos' && key !== 'attrs') yield* expandedIncludes(child, inner)
}

/**
 * The document and every file it reached, ready to be written out; null when no
 * layout holds them all.
 *
 * A file goes where its directive points, not to its canonical path: through a
 * symlink the two differ, and the bundle holds no symlinks.
 */
export function buildBundle(input: BundleInput): Bundle | null {
  const { documentPath, includeRoot, walk } = input
  const documentId = input.documentId ?? documentPath
  const entry = bundlePath(includeRoot, documentPath) === null ? documentId : documentPath
  const placed = new Map([[entry, { id: documentId, source: input.source }]])
  const clashes = new Set<string>()
  for (const { place, id } of expandedIncludes(walk.expanded, path.dirname(entry))) {
    const source = walk.sources.get(id)
    if (source === undefined || bundlePath(includeRoot, id) === null) continue
    const there = placed.get(place)
    if (there === undefined) placed.set(place, { id, source })
    else if (there.id !== id) clashes.add(place)
  }
  const root = layoutRoot(includeRoot, [...placed.keys()])
  if (root === null) return null
  const used = new Set([...placed.values()].map((file) => file.id))
  const unused = walk.dependencies
    .filter((dependency) => dependency.resolved && !used.has(dependency.id))
    .map((dependency) => bundlePath(root, dependency.id) ?? dependency.id)
  return {
    files: [...placed].map(([place, file]) => ({ path: bundlePath(root, place)!, source: file.source })),
    missing: walk.dependencies.filter((dependency) => !dependency.resolved).map((dependency) => dependency.id),
    unused: [...new Set(unused)],
    findings: [
      ...[...clashes].map((place) => `Symlinks make two files share the path ${bundlePath(root, place)}, and only the first is in the bundle.`),
      ...includeFindings(walk.warnings ?? []),
    ],
  }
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
  const { missing, unused, findings } = bundle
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
