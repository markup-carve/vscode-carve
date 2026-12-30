#!/usr/bin/env node
// Generate caption slots from the existing image and fence recognizers.
// Run with --check to verify the committed grammar without rewriting it.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { COLON_CONTAINER_LENGTHS } from './generate-fence-languages.mjs'
import { TOP_LEVEL_COPY } from './grammar-attribution.mjs'

const path = fileURLToPath(new URL('../syntaxes/carve.tmLanguage.json', import.meta.url))
const source = readFileSync(path, 'utf8')
const grammar = JSON.parse(source)
const repository = grammar.repository
const include = (...names) => names.map(name => ({ include: '#' + name }))
const captures = { '0': { patterns: include('caption-quote-prefix', 'caption') } }
const marker = String.raw`(\^)( +)(?![ \t]*$)([^ ].*)$`
const blank = String.raw`^(?:> ?)*[ \t]*\n`
// A table row with its glued attributes and trailing comment, as `#tables` opens it.
const tableRow = repository.tables.patterns[0].begin.match(/^\^\(\?=(\\\|.*)\)$/)?.[1]
if (!tableRow) throw new Error('Table row opener changed')

// A block and the caption directly below it. Any other line ends the host.
// `wholeLine` hosts read the indent of their first line themselves.
function frame(begin, children, prefix = '', quoted = false, wholeLine = false) {
  const caption = '^' + prefix + marker
  // `$` before the lookbehind: a variable-length lookbehind tried at every position of a long line is quadratic (#513).
  // A line of quote marks alone still belongs to a quote, so only an empty line finishes that host.
  const quote = children.some(rule => rule.include === '#block-quotes')
  const finished = quote ? String.raw`$(?<=^[ \t]*\n)` : String.raw`$(?<=^(?:> ?)*[ \t]*\n)`
  const phase = {
    begin: wholeLine || children.some(rule => ['#code-blocks', '#caption-colon-host-in-container'].includes(rule.include))
      ? String.raw`\G(?=[ \t]*\S)` : String.raw`\G[ \t]*(?=\S)`,
    end: String.raw`(?=^(?:> ?)*[ \t]*(?:\^ +|$))|(?=^(?!\G))|` + finished,
    // The line below a closed fence ends the phase before a fence can open on it: in a Carve
    // code block that line may be the outer closer.
    ...(children.some(rule => /^#code-block(?:s|-at-an-indent)/.test(rule.include)) ? {} : { applyEndPatternLast: true }),
    patterns: children,
  }
  return {
    begin,
    // A caption stands directly below its block, with no blank line between (C2-B-146).
    end: caption + '|(?=^(?!\\G))|$(?<=^' + prefix + String.raw`\^ +[^\n]*)|` + finished,
    endCaptures: captures,
    patterns: [phase],
  }
}
const imageRecognizers = repository.images.patterns.filter(rule => typeof rule.match === 'string')
if (imageRecognizers.length !== 2) throw new Error('Expected two single-line image recognizers')
const attributeMatch = repository.attributes.patterns[1]?.match
const payloadStart = attributeMatch?.indexOf(String.raw`\{\s*(?:`) ?? -1
if (payloadStart < 0) throw new Error('Strict attribute payload changed')
const attribute = attributeMatch.slice(payloadStart)
const blockAttributes = String.raw`(?:` + attribute + String.raw`)(?:[ \t]*` + attribute + String.raw`)*[ \t]*$`
// A line that may open a block keeps its block reading when no paragraph is open.
const blockStart = '(?:%%|' + blockAttributes + '|' + String.raw`(?:\*{3,}[ \t]*$|(?:#{1,6}|={1,6}) +(?![ \t]*$)|%{3,}(?: |$)|` + '`{3,}' + String.raw`|:{3,}(?: |$)|>(?: |$)|` + tableRow + String.raw`|\*\[[^\]\n]+\]: |\[[^\]\n]+\]: |:: +(?![ \t]*$)))`
// Only these shapes interrupt an open paragraph in 0.2 (C2-B-012, U-001 to U-013); a heading,
// quote, attribute, definition, term or line comment below prose is paragraph text.
// A quote line with no content ends a quoted paragraph at any depth; a deeper or shallower
// quote line with text continues it (C2-B-154).
const quoteBlank = String.raw`(?:> ?)*>[ \t]*$`
const regionMarker = String.raw`#(?:region[ \t]+[A-Za-z_][A-Za-z0-9_-]*|endregion(?:[ \t]+[A-Za-z_][A-Za-z0-9_-]*)?)[ \t]*$`
const interrupt = String.raw`(?:%%[ \t]*` + regionMarker + String.raw`|\*{3,}[ \t]*$|%{3,}(?: |$)|` + '`{3,}' + String.raw`|:{3,}(?: |$)|` + tableRow + ')'
const gluedAttributes = String.raw`(?:\{[ \t]*(?=[.#:A-Za-z_])(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|[^{}"'\n])*\})*`
const listMarker = String.raw`(?:[-*]|[0-9]+[.)]|[A-Za-z]\.(?=[ {])|[A-Za-z]\)|[ivxlcdmIVXLCDM]+\.(?=[ {])|[ivxlcdmIVXLCDM]+\)|\.)` + gluedAttributes + ' +'
const containerInterrupt = '(?:' + interrupt + '|' + listMarker + String.raw`|: +)`
const containerBlockStart = '(?:' + blockStart + '|' + listMarker + String.raw`|:: +|: +)`
const image = '(?:' + imageRecognizers.map(rule => rule.match).join('|') + ')' + String.raw`(?:[ \t]*` + attribute + String.raw`)*[ \t]*$`
const fence = repository['code-blocks'].patterns.find(rule => rule.begin)?.begin.slice(1)
if (!fence || !fence.includes(String.raw`\2`)) throw new Error('Generic fence capture layout changed')
// A raw-format fence takes no caption (C2-B-147).
const captionableFence = '(?!`{3,} ?=[#+' + String.raw`\-./A-Za-z0-9_])` + fence
const partialImage = String.raw`!\[[^\]\n]*$`
const math = repository.math.patterns[0].match + String.raw`(?:[ \t]*` + attribute + String.raw`)*[ \t]*$`
// Only a one-line image is a caption host in 0.2 (C2-B-017), so a multi-line image is prose.
// A figure group may carry attributes and a glued name (C2-B-119, C2-B-255); reuse the figure rule's run.
const figureRule = repository.divs.patterns.find(rule => typeof rule.match === 'string' && rule.match.includes('(figure)'))
const figureAttributes = figureRule?.match.match(/\(figure\)(\(\?: \*\(.*\)\)\?)\[ \\t\]\*\$$/)?.[1]
if (!figureAttributes) throw new Error('Figure opener attribute run changed')
const colonHost = String.raw`:{3,}(?: *figure` + figureAttributes.replace('(?: *(', '(?: *(?:') + String.raw`| +>)[ \t]*$`
const hosts = [
  ['image', image, include('caption-image-on-host-line', 'caption-prose-continuation')],
  ['table', tableRow, include('table-row-behind-a-container-prefix', 'tables')],
  ['fence', captionableFence, include('code-fence-on-quote-marker-line', 'code-blocks', 'code-block-behind-a-container-prefix')],
  ['math', math, include('caption-math-on-host-line', 'caption-prose-continuation')],
  ['colon', colonHost, include('caption-colon-host')],
]
const closingImage = '(?:' + imageRecognizers.map(rule => {
  const marker = rule.match.includes(String.raw`(\]\()`) ? String.raw`(\]\()` : String.raw`(\])`
  const start = rule.match.indexOf(marker)
  if (start < 0) throw new Error('Image closing syntax changed')
  return rule.match.slice(start)
}).join('|') + ')' + String.raw`(?:[ \t]*` + attribute + String.raw`)*[ \t]*$`
const imageClose = String.raw`[^\]\n]*` + closingImage
function containerChildren(children) {
  return children.map(rule => rule.include === '#caption-multiline-image' ? {
    begin: String.raw`\G` + partialImage,
    end: String.raw`^(?=[ \t]+` + containerInterrupt + String.raw`)|^(?=\S)|^[ \t]*` + imageClose + '|' + blank,
    beginCaptures: { '0': { patterns: include('caption-paragraph-inline') } },
    endCaptures: { '0': { patterns: include('caption-paragraph-inline') } },
    patterns: include('caption-paragraph-inline'),
  } : rule.include === '#caption-prose-continuation' ? { include: '#caption-prose-continuation-in-container' } : rule.include === '#caption-colon-host' ? { include: '#caption-colon-host-in-container' } : rule)
}
const patterns = [
  {
    begin: String.raw`^(?=(?:[-*]|[0-9]+[.)]) +(?:(?:\[[ xX]\]) +)?(:{3,})` + colonHost.slice(String.raw`:{3,}`.length) + ')',
    end: '(?=^)',
    applyEndPatternLast: true,
    patterns: include('lists'),
  },
  frame('^(?=> |>$)', include('block-quotes'), String.raw`[ \t]*`),
]
for (const [kind, host, children] of hosts) {
  const quotedHost = (kind === 'fence' || kind === 'math') ? host.replaceAll(String.raw`\2`, String.raw`\3`) : host
  const quotedChildren = kind === 'fence'
    ? include('code-fence-on-quote-marker-line', 'code-blocks', 'code-block-behind-a-container-prefix')
    : kind === 'colon' ? include('caption-colon-host-quoted')
      : kind === 'multiline-image' ? include('caption-multiline-image-quoted', 'caption-prose-continuation-quoted')
        : ['image', 'math'].includes(kind) ? children.map(rule => rule.include === '#caption-prose-continuation' ? { include: '#caption-prose-continuation-quoted' } : rule) : children
  patterns.push(frame(String.raw`(?<=^((?:> )*>) )\G(?=` + quotedHost + ')', quotedChildren, String.raw`\1 `, true))
}
for (const [, host, children] of hosts) {
  patterns.push(frame('^(?=' + host + ')', children, String.raw`[ \t]*`))
  patterns.push(frame(String.raw`\G(?<=[ \t])(?=` + host + ')', containerChildren(children), String.raw`[ \t]{2,}`))
}
const generated = {
  patterns,
  comment: 'Generated by tools/generate-caption-contexts.mjs. A caption stands directly below its block (C2-B-146).',
}
// Replace only the generated entry, preserving the rest of the file's layout.
const start = source.indexOf('    "captionable-blocks": ')
const end = source.indexOf('\n    "caption-colon-host": ', start)
if (start < 0 || end < 0) throw new Error('Caption entry boundaries changed')
const entry = '    "captionable-blocks": ' + JSON.stringify(generated, null, 2).replaceAll('\n', '\n    ') + ','
let updated = source.slice(0, start) + entry + source.slice(end)
// Inline rules and colon captures share their existing lexical recognizers.
function replaceEntry(text, key, value) {
  const marker = '    "' + key + '": '
  const start = text.indexOf(marker) + marker.length
  if (start < marker.length) throw new Error('Missing generated entry: ' + key)
  let depth = 0, quoted = false, escaped = false, end = start
  for (; end < text.length; end++) {
    const char = text[end]
    if (quoted) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quoted = false
    } else if (char === '"') quoted = true
    else if (char === '{' || char === '[') depth++
    else if (char === '}' || char === ']') {
      if (--depth === 0) { end++; break }
    }
  }
  return text.slice(0, start) + JSON.stringify(value, null, 2).replaceAll('\n', '\n    ') + text.slice(end)
}
for (const [key, host, rules] of [
  ['caption-image-on-host-line', image, ['images', 'attributes']],
  ['caption-math-on-host-line', math, ['math', 'attributes']],
]) {
  updated = replaceEntry(updated, key, {
    match: String.raw`\G` + host,
    captures: { '0': { patterns: include(...rules) } },
  })
}
// A prose host remains eligible only if its next line is a caption;
// continuation text invalidates it.
const captionStart = String.raw`\^ +(?![ \t]*$)[^ ].*$`
updated = replaceEntry(updated, 'caption-prose-continuation', {
  begin: String.raw`^(?![ \t]*(?:` + captionStart + String.raw`|$)|[ \t]*` + interrupt + String.raw`)(?=[ \t]*\S)[ \t]*`,
  end: String.raw`^(?=[ \t]*(?:$|` + interrupt + '))',
  patterns: include('caption-paragraph-inline'),
})
updated = replaceEntry(updated, 'caption-prose-continuation-in-container', {
  begin: String.raw`^([ \t]+)(?!` + captionStart + '|$|' + containerBlockStart + String.raw`)(?=\S)`,
  end: String.raw`^(?=[ \t]*$|\S)|^(?=[ \t]+` + containerInterrupt + ')',
  patterns: include('caption-paragraph-inline'),
})
updated = replaceEntry(updated, 'caption-prose-continuation-quoted', {
  begin: String.raw`^((?:> )+)(?!` + captionStart + String.raw`|[ \t]*$|` + blockStart + String.raw`)(?=[ \t]*\S)`,
  end: String.raw`^(?=(?:> ?)*[ \t]*$)|^(?!\1)|^\1(?=` + interrupt + ')',
  beginCaptures: { '1': { patterns: include('caption-quote-prefix') } },
  patterns: [
    { match: '^(?:> )+', captures: { '0': { patterns: include('caption-quote-prefix') } } },
    ...include('caption-quote-paragraph-inline'),
  ],
})
const otherBlock = '(?=' + interrupt + ')|' + String.raw`[ \t]*(?=%%)`
updated = replaceEntry(updated, 'caption-multiline-image', {
  begin: String.raw`\G` + partialImage,
  end: '^' + imageClose + '|' + blank + '|^(?:' + otherBlock + ')',
  beginCaptures: { '0': { patterns: include('caption-paragraph-inline') } },
  endCaptures: { '0': { patterns: include('caption-paragraph-inline') } },
  patterns: include('caption-paragraph-inline'),
})
updated = replaceEntry(updated, 'caption-multiline-image-quoted', {
  begin: String.raw`(?<=^((?:> )+))\G` + partialImage,
  end: String.raw`^\1` + imageClose + '|' + blank + String.raw`|^(?!\1)|^\1(?:` + otherBlock + ')',
  beginCaptures: { '0': { patterns: include('caption-paragraph-inline') } },
  endCaptures: { '0': { patterns: include('caption-quote-prefix', 'caption-quote-paragraph-inline') } },
  patterns: [{ match: '^(?:> )+', captures: { '0': { patterns: include('caption-quote-prefix') } } }, ...include('caption-quote-paragraph-inline')],
})
const containerHosts = [
  frame(String.raw`\G(?<=[ \t])(?=> |>$)`, include('block-quote-on-marker-line', 'block-quotes'), String.raw`[ \t]+`),
  frame(String.raw`^(?=([ \t]+)(?:> |>$))`, include('block-quote-on-marker-line', 'block-quotes'), String.raw`\1`),
  ...hosts.map(([kind, host, children]) => frame(
    String.raw`^(?=([ \t]+)(?:` + ((kind === 'fence' || kind === 'math') ? host.replaceAll(String.raw`\2`, String.raw`\3`) : host) + '))',
    containerChildren(children), String.raw`\1`,
  )),
]
// The same hosts at an indent of the document or a div. A caption at any indent below belongs to them.
updated = replaceEntry(updated, 'captionable-blocks-at-an-indent', {
  patterns: [
    frame(String.raw`^(?=[ \t]+(?:> |>$))`, include('block-quotes'), String.raw`[ \t]*`, false, true),
    ...hosts.map(([kind, host, children]) => frame(String.raw`^(?=[ \t]+(?:` + host + '))',
      kind === 'fence' ? include('code-block-at-an-indent')
        : kind === 'colon' ? include('caption-colon-host-at-an-indent') : children,
      String.raw`[ \t]*`, false, ['fence', 'colon'].includes(kind))),
  ],
})
updated = replaceEntry(updated, 'captionable-blocks-in-container', {
  patterns: [
    ...include('captionable-blocks'),
    ...containerHosts,
  ],
})
// Div validation comes from the lexical rules, with captures removed so the
// structural regions retain only their own fence and quote-path captures.
function withoutCaptures(regex) {
  if (/\\[1-9]/.test(regex)) throw new Error('Div recognizer gained a backreference')
  let result = '', escaped = false, characterClass = false
  for (let index = 0; index < regex.length; index++) {
    const char = regex[index]
    if (escaped) { result += char; escaped = false; continue }
    if (char === '\\') { result += char; escaped = true; continue }
    if (char === '[') characterClass = true
    if (char === ']') characterClass = false
    result += char === '(' && !characterClass && regex[index + 1] !== '?' ? '(?:' : char
  }
  return result
}
const div = '(?:' + repository.divs.patterns.map(rule => withoutCaptures(rule.match.slice(1))).join('|') + ')'
const colonCaptures = { '0': { patterns: include('caption-colon-tokenizer') } }
// A colon container is a region per fence length, so a fence inside it can
// stop at the container's own closer: the engine closes an unclosed fence
// there. The lengths match generate-fence-languages.mjs.
updated = replaceEntry(updated, 'colon-containers', {
  patterns: COLON_CONTAINER_LENGTHS.map(n => ({
    begin: String.raw`^(?=[ \t]*:{` + n + String.raw`}(?:[ \t]+\S|[A-Za-z0-9_-]))(?=` + div + String.raw`)[ \t]*(:{` + n + String.raw`})[^\n]*$`,
    end: String.raw`^[ \t]*(:{` + n + String.raw`})[ \t]*$`,
    beginCaptures: colonCaptures,
    endCaptures: colonCaptures,
    patterns: [
      frame('^(?=' + fence + ')', include('code-blocks-in-colon-container-' + n, 'code-block-behind-a-container-prefix', 'code-fence-on-quote-marker-line'), String.raw`[ \t]*`),
      ...include('code-blocks-in-colon-container-' + n),
      ...include('typed-metadata-opener-as-text'),
      ...include('colon-container-body'),
    ],
  })).concat({
    // Longer containers: one rule, the closer matched by backreference.
    begin: String.raw`^(?=[ \t]*:{` + (COLON_CONTAINER_LENGTHS.at(-1) + 1) + String.raw`,}(?:[ \t]+\S|[A-Za-z0-9_-]))(?=` + div + String.raw`)[ \t]*(:{` + (COLON_CONTAINER_LENGTHS.at(-1) + 1) + String.raw`,})[^\n]*$`,
    end: String.raw`^[ \t]*(\1)[ \t]*$`,
    beginCaptures: colonCaptures,
    endCaptures: colonCaptures,
    patterns: [
      frame('^(?=' + fence + ')', include('code-blocks-in-long-colon-container', 'code-block-behind-a-container-prefix', 'code-fence-on-quote-marker-line'), String.raw`[ \t]*`),
      ...include('code-blocks-in-long-colon-container'),
      ...include('typed-metadata-opener-as-text'),
      ...include('colon-container-body'),
    ],
  }),
})
const quotePrefix = { match: '^(?:> )+', captures: { '0': { patterns: include('caption-quote-prefix') } } }
const colonBody = repository['container-body'].patterns.map(rule =>
  rule.include === '#captionable-blocks-in-container' ? { include: '#captionable-blocks' }
    : rule.include === '#caption-paragraph-in-container' ? { include: '#caption-paragraph' } : rule)
updated = replaceEntry(updated, 'caption-colon-body', { patterns: colonBody })
// In an indented group a fence runs to its closer, also over lines left of it.
const fenceAtAnIndent = include('code-block-at-an-indent')
for (const [suffix, anchor, endPrefix, quoted, body] of [
  ['', '^', '', false, 'caption-colon-body'],
  ['-in-container', String.raw`(?:\G(?<=[ \t])|^[ \t]+)`, String.raw`[ \t]+`, false, 'container-body'],
  // The closer has no column test and may be longer than the opener (C2-B-109).
  ['-at-an-indent', String.raw`^[ \t]*`, String.raw`[ \t]*`, false, 'caption-colon-body'],
  ['-quoted', String.raw`(?<=^((?:> )*>) )\G`, String.raw`\1 `, true, 'caption-colon-body'],
]) {
  const fence = quoted ? String.raw`\2` : String.raw`\1` + (suffix === '-at-an-indent' ? ':*' : '')
  const end = '^' + endPrefix + '(' + fence + String.raw`)[ \t]*$` + (quoted ? String.raw`|^(?!\1(?: |$))` : '')
  for (const [kind, guard] of [['host', colonHost], ['nested-div', div]]) {
    const key = kind === 'host' ? 'caption-colon-host' + suffix : 'caption-nested-div' + suffix
    updated = replaceEntry(updated, key, {
      begin: anchor + '(?=' + guard + ')' + String.raw`(:{3,})[^\n]*$`,
      end,
      beginCaptures: colonCaptures,
      endCaptures: quoted ? { '0': { patterns: include('caption-quote-prefix', 'caption-colon-tokenizer') } } : colonCaptures,
      patterns: [...(quoted ? [{ ...quotePrefix, match: '^(?:> ?)+' }] : []), ...(suffix === '-at-an-indent' ? fenceAtAnIndent : []), ...include('caption-nested-div' + suffix, body)],
    })
  }
}
const captionStartForLazyQuote = String.raw`\^ +(?![ \t]*$)[^ ].*$`
updated = replaceEntry(updated, 'caption-quote-lazy-line', {
  begin: String.raw`^(?![ \t]*(?:` + captionStartForLazyQuote + String.raw`|$)|[ \t]*` + blockStart + String.raw`)(?=[ \t]*\S)[ \t]*`,
  end: String.raw`^(?=[ \t]*(?:` + captionStartForLazyQuote + '|$|' + interrupt + '))',
  patterns: include('caption-paragraph-inline'),
})
function listVariants(value) {
  if (Array.isArray(value)) return value.map(listVariants)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) =>
    [key, key === 'include' && ['#caption-prose-continuation', '#caption-prose-continuation-in-container'].includes(entry)
      ? '#caption-prose-continuation-in-list' : listVariants(entry)]))
  return value
}
updated = replaceEntry(updated, 'captionable-blocks-in-list', { patterns: listVariants([...patterns, ...containerHosts]) })
updated = replaceEntry(updated, 'caption-list-body', {
  patterns: [...include('term-behind-a-marker'), ...repository['container-body'].patterns.map(rule =>
    rule.include === '#captionable-blocks-in-container' ? { include: '#captionable-blocks-in-list' }
      : rule.include === '#caption-paragraph-in-container' ? { include: '#caption-paragraph-in-list' } : rule)],
})
updated = replaceEntry(updated, 'caption-prose-continuation-in-list', {
  begin: String.raw`^(?![ \t]*(?:` + captionStartForLazyQuote + String.raw`|$)|[ \t]*` + containerBlockStart + String.raw`)(?=[ \t]*\S)[ \t]*`,
  end: String.raw`^(?=[ \t]*(?:$|` + containerInterrupt + '))',
  patterns: include('caption-paragraph-inline'),
})
const attributeGuard = String.raw`(?![ \t]*` + attribute + String.raw`(?:[ \t]*` + attribute + String.raw`)*[ \t]*$)`
const content = attributeGuard + String.raw`(?=[ \t]*\S)`
// A lone `+` right after the opener, tried first inside the paragraph region the opener starts.
const plusMarker = include('plus-marker-after-opener')
// An include or a heading that a `+` attaches to the item or the quote, also behind comment lines
// (C2-B-243) but not a region marker; below prose both would be text.
const wholeInclude = withoutCaptures(repository['include-directive'].patterns[0].match.replace(String.raw`^[ \t]*`, ''))
const attached = headings => [{
  begin: String.raw`^\+[ \t]*\n`,
  end: String.raw`^(?!\G\+[ \t]*$|` + wholeInclude + String.raw`|(?:#{1,6}|={1,6}) +(?![ \t]*$)|[ \t]*%%(?!%|[ \t]*` + regionMarker + '))',
  patterns: [
    // A second `+` attaches nothing: it is text, like the lines below it.
    { begin: String.raw`\G\+(?=[ \t]*$)`, end: String.raw`^(?=[ \t]*(?:$|` + containerInterrupt + '))', patterns: include('caption-paragraph-inline') },
    ...include('include-directive', headings, 'caption-paragraph-inline'),
  ],
}]
const attachedBlock = attached('headings')
const attachedInItem = attached('headings-attached-to-an-item')
// List markers behind a list, note or description marker: `- 1.{.c} [x] text`.
const attributeRun = repository.lists.patterns.map(rule => rule.begin?.match(/^\^\(\[ \\t\]\*\)\(\[-\*\]\)(\(.*\))\(\?: \(\\\[/)?.[1]).find(Boolean)
if (!attributeRun) throw new Error('Bullet attribute run changed')
const nestedMarker = marker => '(' + marker + ')' + attributeRun + String.raw`?(?: (\[[ xX_/>!?-]\] +)| +)`
// A roman numeral is in standard form (C2-B-036), a capital with a dot needs two spaces
// (C2-B-040), and a bare dot is text in front of another one (C2-B-043).
const roman = (i, v, x, l, c, d, m) => `(?=[${i}${v}${x}${l}${c}${d}${m}]{2,9}[.)])${m}{0,3}(?:${c}${m}|${c}${d}|${d}?${c}{0,3})`
  + `(?:${x}${c}|${x}${l}|${l}?${x}{0,3})(?:${i}${x}|${i}${v}|${v}?${i}{0,3})`
const ordered = '[0-9]{1,9}[.)]|(?:[a-z]|' + roman(...'ivxlcdm') + ')[.)]|(?:[A-Z]|' + roman(...'IVXLCDM')
  + String.raw`)(?:\)|\.(?=(?:\{[^{}\n]*\})*  ))|\.(?! +\. )`
const anyMarker = withoutCaptures(nestedMarker('[-*]|' + ordered))
const nestedMarkers = include('markers-behind-a-marker')
// Below a heading attached to an item, a marker inside the item opens a list.
updated = replaceEntry(updated, 'headings-attached-to-an-item', {
  patterns: repository.headings.patterns.map(({ comment, ...rule }) => ({ ...rule, end: rule.end + String.raw`|^(?=[ \t]+` + anyMarker + String.raw`[^ \t\n])` })),
})
updated = replaceEntry(updated, 'markers-behind-a-marker', {
  patterns: [{
    match: String.raw`\G(?<=[ \t])(?:` + anyMarker + String.raw`){1,12}(?=[^ \t\n])`,
    captures: { '0': { patterns: [['unnumbered', '[-*]'], ['numbered', ordered]].map(([kind, marker]) => ({
      name: 'markup.list.' + kind + '.carve',
      match: nestedMarker(marker),
      captures: {
        '1': { name: 'punctuation.definition.list.begin.carve' },
        '2': { name: 'meta.attributes.carve', patterns: include('attribute-items') },
        '3': { name: 'constant.language.task-list.carve', patterns: include('task-state') },
      },
    })) } },
  }],
})
// A term behind a list marker. Its text goes on only past the mark's column, and only a line at
// that column is a term or a description of the list (C2-B-069), so each column has its own rule.
updated = replaceEntry(updated, 'term-behind-a-marker', {
  patterns: [2, 3, 4, 5, 6, 7, 8].map(column => ({
    begin: String.raw`\G(?<=^[^\t\n]{` + column + String.raw`})(?<= )(::)( +)(?![ \t]*$)`,
    beginCaptures: {
      '0': { name: 'markup.list.definition.term.carve' },
      '1': { name: 'keyword.control.definition.carve punctuation.definition.list.begin.carve' },
    },
    end: String.raw`^(?![ \t]*$)(?! {` + column + String.raw`}::?[ \t])`,
    patterns: [
      {
        begin: String.raw`\G`,
        end: '^(?! {' + (column + 1) + String.raw`})|^(?=[ \t]*(?:$|` + interrupt + '|' + anyMarker + '))',
        contentName: 'entity.name.tag.definition.term.carve',
        patterns: include('caption-paragraph-inline'),
      },
      ...include('description-lists', 'description-body-fence-at-a-body-column', 'description-body', 'caption-paragraph-inline'),
    ],
  })),
})
// The same list on the marker line of an item in a quote, one rule per column behind the quote marks.
updated = replaceEntry(updated, 'description-list-in-quoted-item', {
  patterns: [2, 3, 4, 5, 6, 7, 8].flatMap(column => repository['description-list-in-quote'].patterns.map(rule => {
    const own = ' {' + column + '}'
    return {
      ...rule,
      begin: rule.begin.replace(String.raw`\G[ \t]*(::)`, String.raw`\G(?<=^(?:> ){1,8}[^>\t\n]{` + column + String.raw`})(::)`),
      end: rule.end.replace(String.raw`(?:> )+[ \t]*:{1,2}`, String.raw`(?:> )+` + own + ':{1,2}'),
      patterns: rule.patterns.map(part => {
        const key = part.match ? 'match' : 'begin'
        return part[key]?.includes('[ \\t]*((:') ? { ...part, [key]: part[key].replace('[ \\t]*((:', own + '((:') } : part
      }),
    }
  })),
})
// In a heading a brace block is text unless it is glued to a complete inline construct (C2-I-036).
// A region, because a capture reads the line again from its start for every block.
const run = excluded => '[^' + excluded + String.raw`\n]{1,128}`
const span = String.raw`[^\\]\[` + run(String.raw`\[\]`) + String.raw`\]`
// No lookaround inside: the lookbehind that holds these does not allow it.
const inlineHosts = [
  ...['\\*', '/'].map(mark => `[^\\w\\\\{${mark}]${mark}[^\\s${mark}](?:[^${mark}\\n]{0,128}[^\\s${mark}])?${mark}`),
  '`' + run('`') + '`{1,8}',
  span,
  // Link text may hold brackets of its own, such as an image.
  String.raw`[^\\]\[[^\[\]\n]{0,64}(?:\[[^\[\]\n]{0,64}\](?:\([^()\s]{0,128}\))?[^\[\]\n]{0,64}){0,2}\]\([^()\s]{0,128}(?: (?:"[^"\n]{0,64}"|'[^'\n]{0,64}'))?\)`,
  ...[...'+-=^,_~*/'].map(mark => `[^\\\\]\\{\\${mark}${run('{}')}\\${mark}\\}`),
  String.raw`[^\\]<[A-Za-z][A-Za-z0-9+.-]{0,31}:[^<>\s\\]{1,64}>`,
  String.raw`[^\\]<[^<>\s@:]{1,64}@[^<>\s@]{1,64}\.[^<>\s@.]{1,24}>`,
  String.raw`[^\w:(\\]:[\w+-]{1,64}:`,
]
updated = replaceEntry(updated, 'glued-attributes', {
  patterns: [{
    // The long lookbehind runs only behind a closer and in front of a complete block.
    begin: '(?<=[*/`\\])}>:])(?=' + attribute + ')(?<=' + inlineHosts.join('|') + ')\\{',
    end: String.raw`\}(?!` + attribute + ')',
    beginCaptures: { '0': { name: 'punctuation.definition.attributes.begin.carve' } },
    endCaptures: { '0': { name: 'punctuation.definition.attributes.end.carve' } },
    patterns: include('attribute-items'),
  }],
})

updated = replaceEntry(updated, 'caption-paragraph-in-quote', {
  patterns: [{
    begin: String.raw`(?<=((?:> )+))\G` + content,
    end: String.raw`^(?=[ \t]*\1[ \t]*(?:[ \t]*$|` + interrupt + String.raw`))|^(?![ \t]*\1)(?=[ \t]*(?:[ \t]*$|` + quoteBlank + '|' + interrupt + '|' + captionStart + '))',
    patterns: [
      ...plusMarker, ...attachedBlock,
      { match: String.raw`^[ \t]*(?:> )+`, captures: { '0': { patterns: include('caption-quote-prefix') } } },
      ...include('caption-quote-paragraph-inline'),
    ],
  }],
})
updated = replaceEntry(updated, 'caption-paragraph', {
  patterns: [
    {
      begin: String.raw`(?<=^((?:> )+))\G` + content,
      end: String.raw`^(?!\1)(?=[ \t]*(?:$|` + quoteBlank + '|' + interrupt + '|' + captionStart + String.raw`))|^(?=\1[ \t]*(?:[ \t]*$|` + interrupt + '))',
      patterns: [
        ...plusMarker, ...attachedBlock,
        { match: '^(?:> )+', captures: { '0': { patterns: include('caption-quote-prefix') } } },
        ...include('caption-quote-paragraph-inline'),
      ],
    },
    {
      begin: '^' + content + String.raw`[ \t]*`,
      end: String.raw`^(?=[ \t]*(?:[ \t]*$|` + interrupt + '))',
      patterns: include('caption-paragraph-inline'),
    },
    {
      begin: String.raw`\G(?<=[ \t])` + content,
      end: String.raw`^(?=[ \t]*$|\S)|^(?=[ \t]+(?:[ \t]*$|` + interrupt + '))',
      patterns: [...plusMarker, ...attachedInItem, ...include('caption-paragraph-inline')],
    },
  ],
})
updated = replaceEntry(updated, 'caption-paragraph-in-container', {
  comment: 'Nested item markers start a new block inside an item; document-level list markers fold into an open paragraph.',
  patterns: [
    {
      begin: String.raw`^([ \t]+)` + content,
      end: String.raw`^(?=[ \t]*$|\S)|^(?=[ \t]+` + containerInterrupt + ')',
      patterns: include('caption-paragraph-inline'),
    },
    {
      begin: String.raw`\G(?<=[ \t])` + content,
      end: String.raw`^(?=[ \t]*$|\S)|^(?=[ \t]+` + containerInterrupt + ')',
      patterns: [...plusMarker, ...attachedInItem, ...include('caption-paragraph-inline')],
    },
  ],
})
updated = replaceEntry(updated, 'caption-paragraph-in-list', {
  patterns: [
    {
      begin: String.raw`^([ \t]+)` + content,
      end: String.raw`^(?=[ \t]*$)|^(?=[ \t]*` + containerInterrupt + ')',
      patterns: [...attachedInItem, ...include('caption-paragraph-inline')],
    },
    {
      begin: String.raw`\G(?<=[ \t])` + content,
      end: String.raw`^(?=[ \t]*$)|^(?=[ \t]*` + containerInterrupt + ')',
      patterns: [...plusMarker, ...nestedMarkers, ...attachedInItem, ...include('caption-paragraph-inline')],
    },
  ],
})
// A footnote or description body: a list marker at the content column
// interrupts its paragraph, as in a list item (spec model on carve main).
// At column 0 its text holds every line but an interrupter and the opener that
// closes the body (C2-B-024): the next definition below a footnote, the next
// term or description below a description, also a list marker below an indented one.
const noteEnd = closer => String.raw`^(?=[ \t]*(?:$|` + interrupt + String.raw`)|[ \t]+` + listMarker + '|' + closer + ')'
// Behind the marker a block that holds no open text leaves nothing to continue, and a list
// takes the next marker at column 0.
const containerMarks = '(?:> +|' + listMarker + ')*'
const closedOnMarkerLine = '(?=' + containerMarks + String.raw`(?:(?:#{1,6}|={1,6}) +\S|\*{3,}[ \t]*$|%%|:{3,}(?: |$)|::[A-Za-z_][\w-]*\[))`
const listOnMarkerLine = '(?=(?:> +)*' + listMarker + ')'
const noteParagraph = (begin, end) => ({ begin: begin + content, end, patterns: [...(begin.includes('G') ? [...plusMarker, ...nestedMarkers] : []), ...include('caption-paragraph-inline')] })
for (const [key, paragraph, closer] of [
  ['note-body', 'caption-paragraph-in-note', String.raw`\*?\[[^\]\n]+\]: `],
  ['description-text', 'caption-paragraph-in-description', String.raw`::? +(?![ \t]*$)`],
  ['nested-description-text', 'caption-paragraph-in-nested-description', String.raw`[ \t]+::? +(?![ \t]*$)|` + listMarker],
]) {
  const markerLine = [
    [closedOnMarkerLine, noteEnd(String.raw`\S`)],
    [listOnMarkerLine, noteEnd(closer + '|' + listMarker)],
    ['', noteEnd(closer)],
  ].map(([guard, end]) => noteParagraph(String.raw`\G(?<=[ \t])` + guard, end))
  updated = replaceEntry(updated, paragraph, { patterns: [noteParagraph(String.raw`^([ \t]+)`, noteEnd(closer)), ...markerLine] })
  updated = replaceEntry(updated, key, {
    patterns: [
      // Text on a description's marker line comes before the block rules.
      ...(key === 'note-body' ? [] : [...include('include-directive-behind-a-marker'), ...markerLine]),
      ...repository['container-body'].patterns.map(rule =>
        rule.include === '#caption-paragraph-in-container' ? { include: '#' + paragraph } : rule),
    ],
  })
}
const paragraphIndex = grammar.patterns.findIndex(rule => rule.include === '#caption-paragraph')
if (paragraphIndex < 0) throw new Error('Missing paragraph entry')
updated = replaceEntry(updated, 'caption-paragraph-inline', { patterns: [...include('comments', 'thematic-break'), ...grammar.patterns.slice(paragraphIndex + 1)] })
updated = replaceEntry(updated, 'caption-colon-tokenizer', {
  patterns: repository.divs.patterns.map(({ comment, ...rule }) => {
    if (typeof rule.match !== 'string' || !rule.match.startsWith('^')) throw new Error('Colon recognizers must remain anchored match rules')
    // Unanchored, a copy would restart its leading [ \t]* at every space of a long run (#513).
    return { ...rule, match: String.raw`(?:(?<![ \t])|(?![ \t]))` + rule.match.slice(1) }
  }),
})
// A typed metadata block after line 1 needs a blank line above it (C2-B-232), and a list or a note
// takes the blank lines below it. Their top-level copies open the block
// themselves; a div keeps the plain entries, because a typed opener is text in it.
const TOP = TOP_LEVEL_COPY
const topLevel = ['captionable-blocks', 'captionable-blocks-in-list', 'captionable-blocks-in-container', 'lists', 'caption-list-body',
  'definitions', 'note-body', 'description-lists', 'description-body', 'description-text', 'nested-description-text']
const bodies = ['caption-list-body', 'note-body', 'description-text', 'nested-description-text']
const typedOpener = String.raw`---(?: ?)[A-Za-z0-9]+[ \t]*$`
updated = replaceEntry(updated, 'metadata-after-a-blank-line', {
  patterns: [{ begin: String.raw`^[ \t]*\n`, end: '^(?!' + typedOpener + ')', patterns: include('metadata-block') }],
})
function topLevelCopy(value) {
  if (Array.isArray(value)) return value.map(topLevelCopy)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'comment').map(([key, entry]) =>
    [key, key === 'include' && topLevel.includes(entry.slice(1)) ? entry + TOP : topLevelCopy(entry)]))
}
const plain = JSON.parse(updated).repository
for (const key of topLevel) {
  const copy = topLevelCopy(plain[key])
  if (bodies.includes(key)) copy.patterns.unshift(...include('metadata-after-a-blank-line'))
  if (key === 'description-lists') for (const rule of copy.patterns) rule.patterns.unshift(...include('metadata-after-a-blank-line'))
  updated = replaceEntry(updated, key + TOP, copy)
}
updated = replaceEntry(updated, 'colon-container-body', {
  patterns: grammar.patterns.map(rule => ({ include: rule.include.endsWith(TOP) ? rule.include.slice(0, -TOP.length) : rule.include })),
})
if (process.argv.includes('--check')) {
  if (updated !== source) {
    console.error('Caption contexts are stale. Run node tools/generate-caption-contexts.mjs')
    process.exitCode = 1
  }
} else writeFileSync(path, updated)
