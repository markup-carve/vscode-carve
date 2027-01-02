/**
 * Rebase a child's relative destinations against the child's own directory.
 *
 * Inlining a child into a document rendered against the PARENT's path makes
 * every relative link and image in the child resolve from the wrong folder. A
 * child at `chapters/intro.crv` writing `[see](figures/one.png)` means
 * `chapters/figures/one.png`; rendered as part of `book.crv` it silently becomes
 * `figures/one.png` relative to the book (#192).
 *
 * Nothing fails loudly when this is skipped, which is why it is its own module
 * with its own assertions. A broken image is the good case. The bad one is a
 * link that resolves to a DIFFERENT existing file - `figures/one.png` exists
 * beside the book too, and the reader is sent to the wrong page with no error
 * anywhere.
 *
 * `pos.file` carries the child's identity to the node, so the rebase is
 * measured rather than guessed. A node without one inherits its nearest
 * ancestor's, and a node whose file is the parent is left alone.
 *
 * Only genuinely relative destinations move. A scheme (`https:`, `mailto:`), a
 * root-relative path, a protocol-relative `//host`, and a bare fragment all
 * mean something independent of the document's folder, so rewriting them would
 * break what was correct.
 */
import path from 'node:path'

/** Destination fields the AST uses, per node type. */
const FIELDS: Record<string, string> = {
  link: 'href',
  image: 'src',
  link_reference_definition: 'href',
}

const HAS_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

/** Is `destination` resolved against the document's own folder? */
export function isRelativeDestination(destination: string): boolean {
  if (destination === '') return false
  if (destination.startsWith('#')) return false
  if (destination.startsWith('//')) return false
  if (destination.startsWith('/')) return false
  if (HAS_SCHEME.test(destination)) return false
  return true
}

/**
 * `destination`, written in a child at `childPath`, as the parent at
 * `parentPath` would have to write it.
 *
 * A query and a fragment are carried over untouched: they are not path, and
 * splitting them off is what keeps `figures/one.png#fig-1` from being resolved
 * as a filename containing a hash.
 */
export function rebaseDestination(destination: string, childPath: string, parentPath: string): string {
  if (!isRelativeDestination(destination)) return destination
  const cut = destination.search(/[?#]/)
  const target = cut === -1 ? destination : destination.slice(0, cut)
  const suffix = cut === -1 ? '' : destination.slice(cut)
  if (target === '') return destination
  const from = folderInUrl(childPath)
  const base = folderInUrl(parentPath)
  if (from === base) return destination
  const absolute = path.resolve(from, target)
  const relative = path.relative(base, absolute)
  // Two Windows drives have no relative path between them.
  if (path.isAbsolute(relative)) return destination
  const rebased = relative.split(path.sep).join('/')
  // `../a:b.png` can become `a:b.png`, whose colon would read as a scheme.
  const guard = HAS_SCHEME.test(rebased) ? './' : ''
  if (/(?:^|\/)\.{0,2}$/.test(target)) return (rebased === '' ? './' : `${guard}${rebased}/`) + suffix
  if (rebased === '') return `../${path.basename(absolute)}${suffix}`
  return guard + rebased + suffix
}

/** A `srcset` value with every candidate's URL mapped; its density and width descriptors stay. */
export function mapSrcset(value: string, map: (url: string) => string): string {
  let out = ''
  let at = 0
  while (at < value.length) {
    const gap = /[\s,]*/y
    gap.lastIndex = at
    out += gap.exec(value)![0]
    at = gap.lastIndex
    let end = at
    while (end < value.length && !/\s/.test(value[end])) end++
    const word = value.slice(at, end)
    let length = word.length
    while (word[length - 1] === ',') length--
    if (length > 0) out += map(word.slice(0, length))
    at += length
    if (length < word.length) continue
    const comma = value.indexOf(',', at)
    const next = comma === -1 ? value.length : comma
    out += value.slice(at, next)
    at = next
  }
  return out
}

/** The folder of a file, with the characters escaped that would end or change a URL path. */
function folderInUrl(file: string): string {
  const escaped = path.dirname(file).replace(/[%#?\s\x00-\x1f]/g, encodeURIComponent)
  // A backslash is part of a name on POSIX, and a separator on Windows and in a URL.
  return path.sep === '/' ? escaped.replaceAll('\\', '%5C') : escaped
}

interface Node {
  type?: string
  pos?: { file?: string }
  attrs?: { keyValues?: Array<[string, string]> }
  [key: string]: unknown
}

/**
 * Rewrite every relative destination a child contributed, in place.
 *
 * Returns how many moved, so a caller can report it rather than assume it: a
 * rebase that silently did nothing looks exactly like a document with no child
 * links in it.
 */
export function rebaseChildDestinations(doc: unknown, parentPath: string): number {
  return rewriteDestinations(doc, (destination, file) =>
    file === undefined || file === parentPath ? destination : rebaseDestination(destination, file, parentPath))
}

/**
 * Rewrite every relative destination in a document at `fromPath` for an export
 * saved at `toPath`. The destinations of included files are already rebased to
 * `fromPath` at this point.
 */
export function rebaseExportDestinations(doc: unknown, fromPath: string, toPath: string): number {
  return rewriteDestinations(doc, (destination) => rebaseDestination(destination, fromPath, toPath))
}

function rewriteDestinations(
  doc: unknown,
  rewrite: (destination: string, file: string | undefined) => string,
): number {
  let moved = 0
  const walk = (node: unknown, inheritedFile: string | undefined): void => {
    if (Array.isArray(node)) {
      for (const child of node) walk(child, inheritedFile)
      return
    }
    if (!node || typeof node !== 'object') return
    const current = node as Node
    const file = typeof current.pos?.file === 'string' ? current.pos.file : inheritedFile
    const field = current.type ? FIELDS[current.type] : undefined
    if (field !== undefined) {
      const destination = current[field]
      if (typeof destination === 'string') {
        const rebased = rewrite(destination, file)
        if (rebased !== destination) {
          current[field] = rebased
          moved++
        }
      }
    }
    // An image also takes the attributes of its definition and of its paragraph.
    for (const pair of current.attrs?.keyValues ?? []) {
      if (pair[0] !== 'srcset' || typeof pair[1] !== 'string') continue
      pair[1] = mapSrcset(pair[1], (url) => {
        const rebased = rewrite(url, file)
        if (rebased !== url) moved++
        return rebased
      })
    }
    for (const [key, value] of Object.entries(current)) {
      if (key === 'pos') continue
      if (value && typeof value === 'object') walk(value, file)
    }
  }
  walk(doc, undefined)
  return moved
}
