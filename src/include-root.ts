/**
 * Keeps the preview, the exports and carve-lsp on the same `carve.includes.includeRoot`.
 *
 * carve-lsp falls back to the whole workspace folder when it reads a relative
 * root that names no directory inside it. No payload may reach it in that
 * state: includes are off for as long as the root is unusable.
 */
import { readlinkSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { CarveInitializationOptions } from './includes.js'
import type { ServerResolver } from './include-expansion.js'

interface FolderRoot { value: string; root: string }

export interface ServerIncludeSettings { folderRoots?: ReadonlyMap<string, FolderRoot> }

/** The part of carve-lsp's `include-settings.js` the extension calls. */
export interface IncludeSettingsModule {
  readIncludeSettings(sent: CarveInitializationOptions, log: undefined, folders: string[]): ServerIncludeSettings
  readWorkspaceTrusted(sent: CarveInitializationOptions): boolean
  includeOptionsFor(input: {
    uri: string
    settings: ServerIncludeSettings
    workspaceTrusted: boolean
    workspaceRoots: string[]
    cache?: object
  }): { includeRoot?: string; resolver?: ServerResolver } | undefined
}

export interface EnforcedIncludes {
  /** For the include gate: off in each folder without a usable root. */
  settings: ServerIncludeSettings
  /** For carve-lsp, which has one switch for all folders: off when any folder lacks a usable root. */
  payload: CarveInitializationOptions
  /** Changes when carve-lsp has to read its settings again. */
  key: string
}

function relativeRoot(sent: CarveInitializationOptions): string | undefined {
  const value = sent.carve.includes.includeRoot
  return value === undefined || isAbsolute(value) ? undefined : value
}

export function enforcedIncludes(
  module: IncludeSettingsModule,
  sent: CarveInitializationOptions,
  folders: string[],
): EnforcedIncludes {
  const read = module.readIncludeSettings(sent, undefined, folders)
  const value = relativeRoot(sent)
  if (value === undefined) return { settings: read, payload: sent, key: JSON.stringify(sent) }
  const roots = new Map(read.folderRoots)
  const missing = folders.filter((folder) => !roots.has(folder))
  // The gate turns includes off when the root is not the one recorded, and no directory is ''.
  for (const folder of missing) roots.set(folder, { value, root: '' })
  const payload: CarveInitializationOptions = missing.length === 0
    ? sent
    : { ...sent, carve: { ...sent.carve, includes: { enabled: 'off' } } }
  return {
    settings: { ...read, folderRoots: roots },
    payload,
    key: JSON.stringify([payload, missing.length === 0 ? [...roots] : []]),
  }
}

/**
 * The paths whose creation or removal changes a relative root: the root and its
 * parents in each folder, and the same for each symlink on the way.
 */
export function relativeRootPaths(sent: CarveInitializationOptions, folders: string[]): string[] {
  const value = relativeRoot(sent)
  const paths = new Set<string>()
  if (value === undefined) return []
  for (const folder of folders) addSteps(paths, [folder, realFolder(folder)], join(folder, value))
  return [...paths]
}

/** Linux gives up after as many symlinks, so a longer chain or a loop names no directory. */
const MAX_LINKS = 40

function addSteps(paths: Set<string>, bases: string[], root: string): void {
  let target: string | undefined = root
  for (let links = 0; target !== undefined && links <= MAX_LINKS; links++) {
    target = addStepsToLink(paths, bases, target)
  }
}

/** Adds the steps up to the first symlink, and returns where the path goes on from there. */
function addStepsToLink(paths: Set<string>, bases: string[], target: string): string | undefined {
  const base = bases.find((candidate) => isInside(candidate, target))
  // A root outside the folder is unusable, whatever happens there.
  if (base === undefined) return undefined
  const steps = relative(base, target).split(sep).filter((step) => step !== '')
  for (const index of steps.keys()) {
    const path = join(base, ...steps.slice(0, index + 1))
    paths.add(path)
    const link = linkTarget(path)
    if (link !== undefined) return join(link, ...steps.slice(index + 1))
  }
  return undefined
}

function isInside(folder: string, target: string): boolean {
  const path = relative(folder, target)
  return !isAbsolute(path) && path.split(sep)[0] !== '..'
}

function linkTarget(path: string): string | undefined {
  try { return resolve(realpathSync(dirname(path)), readlinkSync(path)) } catch { return undefined }
}

function realFolder(folder: string): string {
  try { return realpathSync(folder) } catch { return folder }
}
