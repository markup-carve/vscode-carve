// Activates the packaged extension (the .vsix content, so .vscodeignore counts)
// in a real VS Code with the bundled language server. Needs a display: run it under xvfb-run on a headless host.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runTests } from '@vscode/test-electron'

const here = dirname(fileURLToPath(import.meta.url))
const workspace = mkdtempSync(join(tmpdir(), 'carve-activation-'))
writeFileSync(join(workspace, 'sample.crv'), '# Title\n\nSome *text*.\n')

const root = resolve(here, '..', '..')
const packed = mkdtempSync(join(tmpdir(), 'carve-vsix-'))
execFileSync('npx', ['--no-install', 'vsce', 'package', '--out', join(packed, 'carve.vsix')], { cwd: root, stdio: 'inherit' })
execFileSync('unzip', ['-q', join(packed, 'carve.vsix'), '-d', packed])

try {
  await runTests({
    version: process.env.VSCODE_TEST_VERSION || 'stable',
    extensionDevelopmentPath: join(packed, 'extension'),
    extensionTestsPath: join(here, 'suite.cjs'),
    launchArgs: [workspace, '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes'],
  })
} catch (error) {
  console.error(error)
  process.exit(1)
}
