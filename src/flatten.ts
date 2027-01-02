/**
 * Flatten a document: one self-contained `.crv` with every include merged in.
 *
 * Deliberately a separate command from the Carve export rather than a mode of
 * it. Spec I15 requires writing a document back as Carve to return the AUTHOR's
 * document, so a plain Carve export must preserve a directive verbatim;
 * flattening asks for the other document, the one that can be handed to
 * something with no filesystem behind it.
 *
 * Expansion goes through the shared include path. A copy replaces each
 * resolved include with its children before the engine writer produces source.
 * The engine resolves the includes, so this code does not repeat that work.
 *
 * NOT REBASED, on purpose. A child's relative destinations are rewritten for a
 * RENDER (#192) because the result is resolved from the parent's folder. `carve
 * flatten` does not rewrite them, and matching it byte for byte is worth more
 * here than being independently right: a flattened file that differs from the
 * CLI's is a bug nobody can see. The gap is real and is filed rather than left
 * unsaid.
 *
 * Kept free of `vscode` imports, like the rest of this tier.
 */
import { expandForRender, includeProblems, type Engine, type ExpandInput, type ExpansionResult } from './include-expansion.js'
import type { DocumentNode, Node, ReadonlyDocumentNode } from '@markup-carve/carve'

/** The engine call this module needs, so a test can see exactly what is called. */
export interface Writer {
  write: (document: ReadonlyDocumentNode) => string
  render: (input: string | ReadonlyDocumentNode) => string
}

/** Copy only changed node slots and replace resolved includes with their body. */
function inlineIncludes(nodes: readonly Node[]): Node[] {
  const result: Node[] = []
  for (const node of nodes) {
    if (node.type === 'include' && node.children) {
      const first = node.children[0]
      const body = first?.type === 'frontmatter' && first.pos?.startLine === 1
        ? node.children.slice(1) : node.children
      for (const child of inlineIncludes(body)) result.push(child)
      continue
    }
    let copy: Node | undefined
    for (const [key, value] of Object.entries(node)) {
      if (!Array.isArray(value) || !value.some((child) => child && typeof child === 'object' && 'type' in child)) {
        continue
      }
      copy ??= { ...node }
      Object.assign(copy, { [key]: inlineIncludes(value as Node[]) })
    }
    result.push(copy ?? node)
  }
  return result
}

export interface FlattenResult {
  text: string
  expansion: ExpansionResult
  /**
   * True when the flattened copy renders differently from the expanded
   * document. Footnote, reference and abbreviation keys are scoped per file
   * (C2-N-054, C2-N-055) and meet in one scope in the copy, so a key that two
   * files define or that only an included file defines can reach elsewhere;
   * `carve flatten` refuses such a file, this command writes it and says so.
   */
  changed: boolean
}

export function flattenDocument(
  engine: Engine & Writer,
  input: Omit<ExpandInput, 'rebase'>,
): FlattenResult {
  const expansion = expandForRender(engine, { ...input, rebase: false })
  const document = expansion.doc as DocumentNode
  const copy: DocumentNode = { ...document, children: inlineIncludes(document.children) as DocumentNode['children'] }
  delete copy.stages
  const source = engine.write(copy)
  const same = engine.render(expansion.doc as ReadonlyDocumentNode) === engine.render(source)
  return { text: source, expansion, changed: !same }
}

export const MAX_FLATTEN_CANDIDATES = 100

export function flattenPath(documentPath: string, exists: (candidate: string) => boolean): string | null {
  const stem = documentPath.replace(/\.crv$/i, '')
  for (let n = 1; n <= MAX_FLATTEN_CANDIDATES; n++) {
    const candidate = n === 1 ? `${stem}.flat.crv` : `${stem}.flat-${n}.crv`
    if (!exists(candidate)) return candidate
  }
  return null
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`
}

/**
 * One line stating what the reader got and the two things that changed without
 * being visible in it.
 */
export function flattenSummary(result: FlattenResult, destination: string): string {
  const parts = [
    `Flattened ${count(result.expansion.expandedFiles.length, 'included file')} into ${destination}.`,
    'The output is canonical Carve, so formatting is normalized rather than preserved.',
  ]
  if (result.changed) {
    parts.push('The flattened copy renders differently: footnote, reference and abbreviation keys apply per file, and in one file they share a scope.')
  }
  const { unexpanded } = result.expansion
  if (unexpanded > 0) {
    parts.push(`${count(unexpanded, 'include')} ${unexpanded === 1 ? 'was not expanded, so its directive is' : 'were not expanded, so their directives are'} still in the output.`)
  }
  parts.push(...includeProblems(result.expansion))
  return parts.join(' ')
}
