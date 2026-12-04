import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vsctm from 'vscode-textmate'
import oniguruma from 'vscode-oniguruma'

await oniguruma.loadWASM(readFileSync('node_modules/vscode-oniguruma/release/onig.wasm').buffer)
const registry = new vsctm.Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (sources) => new oniguruma.OnigScanner(sources),
    createOnigString: (source) => new oniguruma.OnigString(source),
  }),
  loadGrammar: async () => vsctm.parseRawGrammar(readFileSync('syntaxes/carve.tmLanguage.json', 'utf8'), 'carve.tmLanguage.json'),
})
const grammar = await registry.loadGrammar('source.carve')
const { textMateRules } = JSON.parse(readFileSync('package.json', 'utf8')).contributes.configurationDefaults['editor.tokenColorCustomizations']

const sizeOf = (line) => {
  const scopes = grammar.tokenizeLine(line, vsctm.INITIAL).tokens.at(-1).scopes
  return textMateRules.find((rule) => rule.scope.some((scope) => scopes.includes(scope)))?.settings.fontSize
}

test('the default font sizes match the heading scopes of each level', () => {
  for (const prefix of ['', '- ', '> ']) {
    for (const mark of ['=', '#']) {
      const sizes = [1, 2, 3, 4].map((level) => sizeOf(`${prefix}${mark.repeat(level)} Title`))
      assert.deepEqual(sizes, [1.4, 1.25, 1.15, undefined], `${prefix}${mark}`)
    }
  }
  assert.equal(sizeOf('Text'), undefined)
})
