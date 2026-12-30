import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { carveLightTheme, carveDarkTheme } from '@markup-carve/carve-grammars/shiki/themes'
import palette from '@markup-carve/carve-grammars/themes/palette.json' with { type: 'json' }

// The shared rules name carve-grammars scopes; this grammar has its own name for some of them.
// [carve-grammars scope of a rule, scopes here that take its color]
const LOCAL_SCOPES = [
  ['punctuation.definition.admonition', ['punctuation.definition.div']],
  ['entity.name.tag.admonition', ['entity.name.type.div']],
  ['entity.name.tag.figure-group', ['entity.name.type.figure-group']],
  ['fenced_code.block.language', ['entity.name.type.language']],
  ['constant.other.raw.format', ['entity.name.type.format']],
  ['markup.raw.code', ['markup.raw.block.fenced.code']],
  ['markup.math', ['markup.other.math']],
  ['markup.caption', ['string.unquoted.caption']],
  ['punctuation.definition.list.definition', ['keyword.control.definition punctuation.definition.list']],
  ['constant', ['entity.name.label.carve', 'punctuation.definition.smartquote.carve']],
  ['string', ['meta.footnote.inline.carve']],
  ['punctuation.definition.link', ['punctuation.definition.metadata.begin.carve', 'punctuation.definition.metadata.end.carve']],
]

function localRules(rules) {
  const unused = new Set(LOCAL_SCOPES)
  const mapped = rules.map((rule) => {
    const scopes = [rule.scope].flat()
    const added = LOCAL_SCOPES.filter(([shared]) => scopes.includes(shared))
    for (const entry of added) unused.delete(entry)
    return added.length ? { ...rule, scope: [...scopes, ...added.flatMap(([, local]) => local)] } : rule
  })
  if (unused.size) throw new Error(`carve-grammars has no rule for ${[...unused].map(([shared]) => shared).join(', ')}`)
  return mapped
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const check = process.argv.includes('--check')

for (const [mode, source] of [['light', carveLightTheme], ['dark', carveDarkTheme]]) {
  const colors = { ...source.colors }
  colors['editor.background'] = palette[mode].background
  colors['editor.foreground'] = palette[mode].foreground
  const theme = {
    name: `Carve ${mode === 'light' ? 'Light' : 'Dark'}`,
    type: mode,
    colors,
    // The server's few token types would flatten these rules.
    semanticHighlighting: false,
    tokenColors: localRules(source.tokenColors),
  }
  const file = resolve(root, `themes/carve-${mode}-color-theme.json`)
  const content = `${JSON.stringify(theme, null, 2)}\n`
  if (check) {
    if (readFileSync(file, 'utf8') !== content) throw new Error(`${file} differs from carve-grammars`)
  } else {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
}
