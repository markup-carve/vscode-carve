import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vsctm from 'vscode-textmate'
import oniguruma from 'vscode-oniguruma'

await oniguruma.loadWASM(readFileSync(resolve('node_modules/vscode-oniguruma/release/onig.wasm')).buffer)
const registry = new vsctm.Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (sources) => new oniguruma.OnigScanner(sources),
    createOnigString: (source) => new oniguruma.OnigString(source),
  }),
  loadGrammar: async () => vsctm.parseRawGrammar(readFileSync(resolve('syntaxes/carve.tmLanguage.json'), 'utf8'), 'carve.tmLanguage.json'),
})
const grammar = await registry.loadGrammar('source.carve')

function smart(source) {
  const tokens = grammar.tokenizeLine(source, vsctm.INITIAL).tokens
  return tokens.filter((token) => token.scopes.includes('constant.character.typography.carve'))
    .map((token) => source.slice(token.startIndex, token.endIndex))
}

const arrows = ['<--->', '<-->', '<---', '<--', '--->', '-->', '<===>', '<==>', '<===', '<==', '===>', '==>']
for (const arrow of arrows) {
  test(`exact arrow ${arrow}`, () => assert.deepEqual(smart(`a ${arrow} b`), [arrow]))
}
for (const [source, expected] of [
  ['a >--> b', ['-->']],
  ['a -==> b', ['==>']],
  ['a >-- b', ['--']],
]) {
  test(`operator suffix ${source}`, () => assert.deepEqual(smart(source), expected))
}
for (const source of ['<->', '->', '<=>', '=>', '!==', '---->', '<----', '<-----', '<====>', '!------>']) {
  test(`operator remains text ${source}`, () => assert.deepEqual(smart(`a ${source} b`), []))
}
for (const [source, expected] of [
  ['<===>=', ['<===>']],
  ['<--->-', ['<--->']],
  ['--><', ['-->']],
  ['-->>', ['-->']],
  ['--<', ['--']],
  ['-->-', ['-->']],
  ['--=', ['--']],
  ['-->!', ['-->']],
]) {
  test(`operator keeps smart prefix ${source}`, () => assert.deepEqual(smart(`a ${source} b`), expected))
}
for (const comparison of ['!=', '<=', '>=']) {
  test(`exact comparison ${comparison}`, () => assert.deepEqual(smart(`a ${comparison} b`), [comparison]))
}
