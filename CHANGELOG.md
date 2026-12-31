# Changelog

All notable changes to the Carve VS Code extension are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.2.5] - 2026-12-31

### Breaking

- The preview, the exports and the language server read at most 1,000 includes per document, refused ones counted too. Later ones stay as written. Split a larger document (#535).

### Fixes

- Small highlighting gaps are closed. List markers and terms behind another marker, attributes glued to inline markup in a heading, a heading below a `+`, captions below an indented block and language tags longer than eight characters now get their color, and a line below a raw-format fence or below a blank line is no longer colored as a caption (#534).
- In a Carve code block that holds another fence, the rest of the file is no longer colored as code when the inner fence closes on the line right above the outer closing fence (#533).
- A line with thousands of colons no longer freezes highlighting (#536).
- Changing two Carve settings in quick succession, or running **Carve: Restart Language Server** twice, restarts the language server once and cleanly. A server that is too busy to answer the stop request is replaced as well (#523, #529).
- A restart of the language server never leaves the old one running beside the new one, also after two crashes in a row (#530).
- A language server that hangs, also while it starts, is stopped when a restart replaces it (#530).
- **Carve: Export Bundle** always contains the main document and every included file, with unsaved changes as you see them in the editor. Exports and the flatten commands name each include that failed and the reason (#524, #529).
- **Carve: Export to Markdown** names what Markdown cannot hold, such as raw LaTeX or merged table cells. An HTML or Markdown export saved in another folder keeps its relative links, images and wiki links working (#525).
- PDF export through `crv2pdf` leaves include directives as written when `carve.includes.enabled` turns includes off, as the preview and the other exports do (#535).
- A relative `carve.includes.includeRoot` works in the preview and the exports, per folder in a multi-root workspace. While it names no folder, includes are off (#535).
- Shift+Tab moves every selected list item, not only the first (#535, #537).
- An open preview renders again when an include setting changes or an included file outside the workspace is saved, and closing it clears its include diagnostics. Scroll sync places included content at the line of its directive (#526).
- `:wiki[...]` links in an included file start at the folder of that file. While the preview scrolls beside a closed tab or details block, the editor stays with the visible paragraph (#529).
- Tab and Shift+Tab work on list items whose marker carries attributes, such as `-{.red} two`, and on lines such as `- - -`. Color pickers no longer stall documents with thousands of colors (#522).

### Improvements

- **Carve Light** and **Carve Dark** give markers such as `:::`, math, footnotes and reference titles their own color, and the stock Light+ and Dark+ themes show `:::`, code fences, heading marks, definition marks and `^` in a color of their own (#531).
- A Markdown `|---|` line in a table gets a warning, because Carve reads it as a row of data (#535).
- The preview and HTML exports use carve-css 0.2.3: figures of table charts are styled, a tab set with six to twelve tabs shows one panel at a time, and dark pages, closed details and long listings print readably and in full (#535).
- The extension is built on Carve 0.2.5, carve-lsp 0.2.5 and carve-grammars 0.2.11 (#535).

## [0.2.4] - 2026-12-19

### Fixes

- A fence or div opener that ends in an attribute block, such as ```` ```js {.x} ```` or `::: note {#id}`, now opens its block. Before, the line was prose and its closer opened a code block that ran to the end of the document. Further words in an opener no longer stop it from opening either (#512).
- Long opener lines, such as a fence with a very long title or a colon run followed by many spaces, tokenize in linear time instead of stalling highlighting (#513, #514).

### Improvements

- Preview and HTML export use carve-grammars 0.2.9, so the attribute block that ends a fence or div opener is colored (#517).
- The extension is built on Carve 0.2.3 and carve-grammars 0.2.9. Preview and HTML export use carve-grammars 0.2.9 for code highlighting (#515).
- The bundled language server is carve-lsp 0.2.4. Table actions insert, delete and move rows and columns, set column alignment and sort rows by a column. Fragment links follow render order, and references, rename and cross-reference targets follow the engine (#519, #520).
- Carve 0.2.3 turns its style rules off by default. The guide lists them and shows how `carve.severities` turns one back on (#515).

## [0.2.3] - 2026-12-15

### Fixes

- The grammar check now flags regressions in definition list highlighting after the removal of an obsolete exception (#509, #510).

### Improvements

- The extension is built on Carve 0.2.2, carve-grammars 0.2.5, and carve-lsp 0.2.2. Preview and HTML export use the updated grammar for code highlighting (#508).

## [0.2.2] - 2026-12-12

### Fixes

- Keep preview table cells in their columns when the editor cursor is on a table row (#504).
- Highlight the exact Carve 0.2.1 arrow and comparison runs without coloring prefixes of longer or compound operators (#503).
- Bundle carve-grammars 0.2.3 so a valid arrow directly after another operator character is highlighted (markup-carve/carve-grammars#1091).
- Keep smart dash and arrow color when unrelated punctuation follows the operator, including `--><` and `-->-` (#499).

### Improvements

- Show semantic name examples with attribute spans (#502, #506).

## [0.2.1] - 2026-12-04

The extension reads, previews and edits documents as Carve 0.2. It replaces the 0.2.0 package on the marketplaces, whose language server did not start (#495).

### Breaking

- Preview, export, import, formatting and the bundled language server run on the Carve 0.2 engine (carve-js and carve-lsp 0.2). Carve 0.1 source can read differently; `carve upgrade` rewrites it (#448, #450, #453).
- The grammar's root scope is `source.carve`, as in carve-grammars. Themes or injections that target `text.carve` need the new name (#451, #453).
- The preview renders 0.2 citations, written `:cite[key]` with a references directive; `[@key]` is text. Wiki links are written `:wiki[Page]`, and a tab's label is its quoted title (#453, #454).
- **Carve: Export as a self-contained Carve file** no longer renames colliding ids or footnote labels. Carve 0.2 scopes footnote, reference and abbreviation keys per file, so the summary says when the copy renders differently (#454).

### Fixes

- Clean Markdown imports no longer show a dropped-construct warning. Import warnings count only reported losses and simplifications, including HTML whitespace normalization.
- A table row followed by a `%%` comment is highlighted as a row (C2-B-167).
- A line of many unclosed inline openers highlights in linear time instead of rescanning the line for each opener (#455).
- `std::vec[0]` and names that end in `-` or `_` are text, not inline extensions, as Carve 0.2 reads them (#482).
- A line directly under description or footnote text is highlighted as text, not as the heading, quote or list it would open elsewhere (#484).
- A typed metadata block after a list, a quote, a fence, a table, a description list or a footnote is highlighted (#486).
- Reference labels that wrap over a line receive the same syntax color as labels on one line (#493).
- A comment block closed by a longer `%` run no longer colors the rest of the document as a comment (#490, #497).

### Improvements

- `carve.preview.headingShift` (0 to 5, default 0) shifts heading levels in the preview and the HTML export (#467).
- `carve.lint.upgrade` runs the 0.1 migration rules and offers their quick fixes, for moving a 0.1 document to 0.2 (#470).
- Snippet definitions (`{$name}: value`) and uses (`{{ $name }}`) are highlighted (#481).
- Leaf extension lines (`::youtube[ID]{width=640}`) and glued div names (`:::note`) are highlighted (#482).
- Typed metadata blocks (`---yaml`, `---toml`, `---json`) are highlighted after line 1 (#485).
- Headings of levels 1 to 3 use a larger font in the editor (#491, #498).

**Full Changelog**: https://github.com/markup-carve/vscode-carve/compare/v0.1.19...v0.2.1

## [0.1.19] - 2026-11-26

The bundled language server no longer keeps a CPU core busy while a large workspace is open.

### Fixes

- The extension bundles carve-lsp 0.1.17. Position lookups in the server no longer slow down with file size, so startup indexing, links, highlights and selection ranges stay fast in large documents, and workspace diagnostics are sent once and then only when something changes (#471, markup-carve/carve-lsp#668).

**Full Changelog**: https://github.com/markup-carve/vscode-carve/compare/v0.1.18...v0.1.19

## [0.1.18] - 2026-11-12

A hotfix: 0.1.17 failed to activate, so no Carve feature in VS Code worked.

### Fixes

- The extension activates again with the bundled carve-lsp 0.1.16. The server also lists `carve.exportPdf`, and the second registration of that command failed activation with "command 'carve.exportPdf' already exists". The language client now leaves the commands the extension owns to the extension (#446).
- Carve code blocks in the preview and in exported HTML highlight a description marker under a term that follows paragraph text, and no longer mark a `- ` line above it as a list bullet (carve-grammars main) (#444, #445).

**Full Changelog**: https://github.com/markup-carve/vscode-carve/compare/v0.1.17...v0.1.18

## [0.1.17] - 2026-11-12

The extension follows the Carve 0.1.14 wave through carve-js 0.1.17 and carve-lsp 0.1.16, exports to PDF, and ships shared Carve colors.

### Fixes

- A fenced code or comment block inside a nested quote, or in a quote on a list marker line, closes at its own depth (#440, #441).
- Block openers at an indent at document level (headings, breaks, tables, fences) and definitions in every container get their scopes, and a block opener under a definition term ends the term (#436, #437).
- Captioned `{.diff}` fences show added and removed lines in the editor and preview (#427, #428).
- Captions use the updated grammar colors in the editor and preview (#427, #428).
- A captioned `{.diff}` fence gets the diff border in the preview (carve-css 0.1.10) (#443).
- The preview renders prose, comments and nested blocks faster, and a tab-led `{` run that misses its column stays text (carve-js 0.1.17) (#443).
- The bundled demo document renders correctly on the engine, and the table snippet writes native `|=` header cells (#429).
- Definition markers take theme colors (#425).

### Improvements

- Carve documents export to PDF through crv2pdf or an installed browser, also from read-only sources (#432).
- Carve light and dark editor themes and a shared preview palette (#426).
- The bundled engine (carve-js 0.1.17) and language server (carve-lsp 0.1.16) follow the Carve 0.1.14 readings: braced cell alignment (`|={>}`) with a quick fix for the deprecated glued prefix, frontmatter without a closer, two spaces after a letter or roman dot marker, hint-severity lint findings, and the renamed lint rules (#438, #439, #443).

**Full Changelog**: https://github.com/markup-carve/vscode-carve/compare/v0.1.16...v0.1.17

## [0.1.16] - 2026-10-26

Task markers now show their state in both the editor and preview. Table and list markers are easier to distinguish while editing.

### Fixes

- Progress and blocked tasks display their authored states, and `_` remains an open task alias (#418, #416).
- Task boxes align with their list text in the preview (#414).

### Improvements

- List, quote, continuation, and table markers use consistent editor colors. Table headers, alignment, spans, and continuation markers have distinct preview colors (#416).

**Full Changelog**: https://github.com/markup-carve/vscode-carve/compare/v0.1.15...v0.1.16

## [0.1.15] - 2026-10-24

The preview and HTML export follow the current table span, wrapped attribute, and continuation marker rules.

### Fixes

- Padded table spans, wrapped attributes, and refused continuation markers render consistently in the preview and HTML export (#405, #408, #409).

**Full Changelog**: https://github.com/markup-carve/vscode-carve/compare/v0.1.14...v0.1.15

## [0.1.14] - 2026-10-23

The preview and HTML export render diagrams consistently and highlight nested content after a leading blank line.

### Fixes

- The preview highlights lists after a leading blank line and handles description markers under lazy text and at a footnote body column (#397).
- The HTML export loads the bundled Mermaid version so diagrams render the same as in the preview (#399, #400).

**Full Changelog**: https://github.com/markup-carve/vscode-carve/compare/v0.1.13...v0.1.14

## [0.1.13] - 2026-10-23

### Changed

- Bundle carve 0.1.13, carve-lsp 0.1.14 and carve-grammars 0.1.18, with the Carve 0.1.11 corpus in the editor checks. The server reads `.carverc.json` key by key, so table alignment and the other project settings apply in VS Code (#376, #395).

### Added

- Settings for `carve.extensions`, `carve.platforms`, `carve.severities`, inlay hints and `carve.format.alignTables`. Only settings the user set are sent to the server, so `.carverc.json` values are not overridden by defaults (#377, #378).
- `csv` and `tsv` fence bodies are highlighted, including `{table}` delimited tables, in the editor, the preview and the HTML export (#381, #395).
- `carve.csv.columnColors` colors each column of a `csv` or `tsv` fence body, off by default (#383, #396).
- The leading `+` and `-` in `{.diff}` code fences are colored green and red in the editor (#385).
- A color picker for hex values in `:color[...]` extensions (#391).

### Fixed

- A `+` is scoped as the continuation marker only after a list or description marker on its line (`- +`, `1. - +`, `: +`); a lone or refused `+` and glued `>+` stay text, and the marker is scoped as an operator (#387, #389).
- Braces after an escaped bracket, an escaped link closer or a non-link parenthesis stay text instead of an attribute block (#379).
- `kbd`, `abbr` and `time` names in a span's attribute block are scoped as span attributes (#374, #375).

## [0.1.12] - 2026-10-18

### Changed

- Bundle carve 0.1.12, carve-lsp 0.1.13 and carve-grammars 0.1.17, with the Carve 0.1.10 corpus in the editor checks (#363).

### Fixed

- Refresh a parent preview after an included file changes. Preview, export and flatten use unsaved text from open included files (#364).
- Inline highlighting keeps cross-references, autolinks and link destinations intact inside surrounding markup. Keycap stars stay literal; combined bold-italic no longer opens after a word character or slash, while valid bold inside it stays highlighted (#368).
- An unclosed fence under an open container paragraph stays paragraph text in the editor. Nested list and definition markers and parsed CSV and TSV table bodies receive editor highlighting (#371, #372, #373).

## [0.1.11] - 2026-10-15

### Changed

- The bundled language server is carve-lsp 0.1.12 (#361).
- The preview and the HTML export highlight `carve` fences with carve-grammars
  0.1.16 (#362).

### Fixed

- In the preview and the HTML export, a `carve` fence holding a closed code
  fence longer than 32 KB is highlighted up to that fence's closer instead of
  as code to the end (#362, markup-carve/carve-grammars#713).

## [0.1.10] - 2026-10-14

### Changed

- The bundled language server is carve-lsp 0.1.11, which provides list indentation (#355). The bundled syntax grammar is carve-grammars 0.1.15, which keeps a table continuation join as one space (#359).
- The bundled stylesheet is carve-css 0.1.5 (#335, #351).
- Format on type is enabled by default for Carve documents (#342).
- The bundled engine is carve 0.1.11 (#349). The preview and the HTML export render the spec 0.1.9 corpus, including nested braced emphasis, escapes in image alt text and the fence-closer measurement rulings. The flatten command keeps counting renamed ids under the engine's new `include-id-rename` warning.

### Added

- Tab and Shift+Tab route list items through the bundled language server; with the server disabled, the editor key applies (#345).
- A bare list marker holds the previous preview until the item gains content or the cursor leaves it (#343).
- Fenced code blocks highlight in 28 more languages, among them F# (`f#`), Objective-C, CUDA, LaTeX, reStructuredText, Clojure, Julia, Razor and JSON Lines, and `node` opens a JavaScript fence. Blade, Twig, Vue, Svelte and GraphQL fences highlight once their VS Code extension is installed. The list now comes from the fence-language table in carve-grammars (#332, markup-carve/carve-grammars#646).

### Fixed

- The `bolditalic`, `highlight`, `insert` and `delete` snippets write `/*x*/`, `=x=`, `{+x+}` and `{-x-}`. The old bodies (`***x***`, `==x==`, `++x++`, `--x--`) render as literal text (#354).
- The `carve.preview.emoji` setting reaches the preview. The engine reads the map as its `symbols` option, and each glyph is written as text (#354).
- A relative image path shows in the preview. The preview may load files from the document's folder and its workspace folder (#354).
- A bare `:::` closer no longer starts a fold of its own (#354).
- Toggle Line Comment writes `%%`, and typing `$` no longer inserts a second one (inline math is spelled `` $`x` ``) (#354).
- A long line of unclosed inline openers no longer freezes the editor. `{*a {/b ` repeated 250 times took 38 seconds to highlight; braced and bare openers now check for a closer before scanning their body (#356).
- Block quotes highlight their inline markup, list items, description lists, lazy lines and nested quotes. A star with no closer on its quote line stays text (#356).
- An unclosed code fence inside a `:::` container stops at the container's closer instead of running to the end of the file, for containers of three to five colons (#356).
- Containers of six or more colons also stop an unclosed fence at their closer; a fence inside one is highlighted without its embedded language (#357).
- A line whose span closers all sit behind escapes or inside code spans no longer takes seconds to highlight (#357).
- An unclosed `---` front matter block ends at the first column-0 line that cannot start a YAML mapping, so the rest of the document is no longer highlighted as YAML. Mapping-shaped lines and `#` lines right after the opener still read as front matter (#356).
- `\|` in a table row is an escaped pipe, not a cell separator, and every ASCII punctuation character can be escaped, so `\$`, `\:smile:` and `\{{ x }}` stay text (#356).
- A list marker under a footnote or description paragraph is paragraph text, as the engine reads it. A list item's own sublist is unchanged (#356).
- Headings, captions, link text and span text highlight the inline markup inside them (#356).
- Enter on a `:::` or code fence opener on the last line of a document keeps the cursor on the new body line. The language server's closer arrived as one insert at the cursor there, and VS Code moved the cursor past the closer (#358).
- Link text highlighting starts at the bracket that opens the link (#350). In `a [b [x](u) c]` only `[x](u)` is highlighted as a link, as the engine renders it; before, the highlight began at the outer `[`. Link text holding a bracket pair, such as `[a [b] c](u)`, is highlighted now too. Reference links follow the same rule.
- A pipe line is a table row only when it ends in a closing pipe, optionally followed by an attribute block (#350). A lone `|`, `| a | b` and `- | a | b` are highlighted as the paragraph text the engine renders, and a `+ c |` line below such a line is no continuation row.

## [0.1.9] - 2026-10-08

### Changed

- The bundled engine is carve 0.1.10 (#313). Colon-fence metadata slots, positional table-body metadata, case-exact name lookups and the Markdown-import fidelity fixes reach the preview, the export and the import command.
- The bundled stylesheet is carve-css 0.1.4 (#318, #322).

### Fixed

- Quote previews and HTML exports use readable text, a visible border and attribution aligned with the quote body (markup-carve/carve-css#32).
- A fence that is a description body is highlighted as a fenced code block, with its language, instead of as an inline code span that swallowed the lines under it (#320).
- A description body needs a `::` term above it. A lone `: ` line stays prose, and the fence rule from #320 no longer opens a code block on one (#326).
- An abbreviation definition at a container's content column, and a table continuation row with no table row above it, are no longer highlighted as those constructs. Neither is one to the engine, at a container's content column or at the document level (#329).
- A `%%` run inside a code span stays code in a heading and in a caption, instead of being highlighted as a comment (#297, #299).
- Caption highlighting needs a captionable block before it. A bare `^` line stays prose (#300).
- A container opener whose name is readable but whose metadata is not keeps its fence and its name highlighted (#298).
- A tab set and a code group show a panel in the preview and the HTML export again, past twelve tabs as well (#318).
- A block image is separated from the block that follows it, so a blank line between two images reaches the preview (#318).
- Nested links, insertions, deletions and code spans inside a highlight take the highlight's colors, and forced-colors contrast is fixed for code-callout badges, color swatches and revealed spoilers (#318).

## [0.1.8] - 2026-09-30

### Added

- **Import from Markdown or HTML.** `Carve: Import from Markdown or HTML` converts a `.md` or `.html` file to a sibling `.crv`, from the command palette or the explorer context menu (#274).
- **Fenced code bodies highlight in the fence's language.** About 38 languages, each mapped in `embeddedLanguages` so comment toggling and brackets follow the embedded language, and a `carve` or `crv` fence embeds the Carve grammar itself (#277, #278).
- **Fences tagged `carve` highlight in the preview and the HTML export.** The preview bundles the highlight.js grammar for Carve and the export loads the same file from jsDelivr (#276).
- **Table markers are colored** in the editor, the preview and the HTML export, including inside Carve code fences. A pipe inside a code span or a non-Carve fence is left alone, and `|< |` stays a colspan while `|=>` is colored whole (#279, #280).

### Changed

- **The language server's export source actions are turned off**, so export is no longer listed twice once carve-lsp ships the actions (markup-carve/carve-lsp#262).

### Fixed

- **The preview renders again.** In 0.1.7 its inline script did not parse, so no code highlighting, no `{.diff}` presentation, no math, no Mermaid and no charts reached the webview. A test now parses every inline script in the preview and export HTML (#275).
- **An empty code fence renders no characters** instead of a single newline, and a list marker retained below its content column stays text instead of opening a nested list. The bundled engine and language server are 0.1.9 (#293).
- **A gallery collapses instead of overflowing a narrow preview.** Its tiles now take the smaller of the configured minimum and the full width, so a gallery whose minimum is wider than the pane no longer forces a horizontal scrollbar. A scroll-wrapped table takes a minimum width, and print footnote size, link destinations and index columns become adjustable. The bundled stylesheet is carve-css 0.1.1 (#295).

## [0.1.7] - 2026-09-21

### Added

- **The preview presents `{.diff}` on a language fence** (#216). Added and removed lines are marked per line, on top of the language highlighting.
- **Include selections in the language server** (#268). carve-lsp 0.1.7 diagnoses, navigates and completes a `@lines` range or a named section on an include directive, and resolves a crossref whose target an included file supplies.

### Changed

- **Engine and language server are released versions** (#267, #268). The extension bundles carve-js 0.1.7 and carve-lsp 0.1.7, one engine copy between them, instead of an unreleased carve-js revision.

### Fixed

- **Include warnings land on the right characters after an emoji** (#213). The engine's codepoint offsets are converted to the editor's UTF-16 units.
- **Highlighting of emphasis content matches the spec** (#247, #248, #257, #258, #262, #264). Bold, bare emphasis, forced and braced spans scope their inline content, and star runs open and close a bold run where the spec does.
- **Highlighting of link destinations, attribute blocks, comments and substitutions matches the spec** (#227, #229, #233, #238, #239, #241, #244, #263). A bare delimiter inside a destination no longer closes a run, a detached attribute block is prose, a comment may hold a `}`, and a substitution splits only at a top-level arrow.

## [0.1.6] - 2026-09-15

### Added

- **The preview expands includes, on by default** (#185, #190, #207). `{{ path }}` is resolved against the workspace root, falling back to the document's own folder, so the preview and the `carve` CLI agree. The preview re-renders when an included file changes - a target that did not exist yet included - every refusal the spec names is published as a diagnostic, and child sources are cached on identity plus modification time. `carve.includes.enabled` turns it off.
- **HTML and Markdown export with the includes resolved** (#191, #207). Every target except Carve source expands; a plain Carve export must not, per spec I15.
- **Flatten: one self-contained `.crv`, to a file or to the clipboard** (#191, #198, #208). `Carve: Export as a self-contained Carve file` and `Carve: Copy as a single document`. Both report the two invisible side effects: the output is canonical Carve, and colliding explicit ids and footnote labels are renamed (spec I5).
- **Export a document together with the files it includes** (#199). `Carve: Export Bundle` writes the document and every file it pulls in into a folder beside it, directives and file boundaries intact.
- **Include resolution in the language server** (#193). Go-to-definition and path completion on a target, headings from an included file in the symbol list, a diagnostic where a directive would otherwise read as prose, and a watcher over every target it attempted.
- **Typed frontmatter is highlighted with its own language** (#186, #187). A JSON, TOML or YAML frontmatter block is delegated to that grammar instead of being scoped as Carve.

### Changed

- **The bundled engine carries the include pass** (#183, #201, #207). `@markup-carve/carve` is pinned at a carve-js revision rather than a published version, because `expandIncludes` and the `renderDocument` seam are merged upstream and unreleased. The resolved tree is still required to hold exactly one copy of the engine.

### Fixed

- **A child's relative links and images resolve against the CHILD** (#192, #207). A chapter writing `[see](figures/one.png)` means the chapter's folder; rendered as part of a book it silently meant the book's. A broken image was the good case - the bad one is a link reaching a different existing file.
- **One extension set does the parse and the render** (#209). Several of the preview's extensions change the parse, so expanding includes could change how the parent's own text was read. A child is still parsed without the set, which is an engine limit - markup-carve/carve-js#1693.
- **Carve inside a Markdown fence is highlighted** (#194).
- **An include directive's scope and its quoted options** (#188, #195, #204). The reserved directive is scoped, a quoted option value is read as one value, and the directive closes at the first `}}` outside a quoted run.

## [0.1.5] - 2026-09-09

### Added

- **Canonical formatting is reachable** (#171). A new `carve.formatter` mode and an on-demand `Carve: Format Document (canonical)` command run the full `carve fmt` through the bundled engine, so format-on-save cannot silently canonicalize a document you did not mean to.

### Fixed

- **The preview no longer jitters the editor as you type** (#171). Editor and preview each synced to the other with nothing telling a viewport change caused by typing apart from one caused by scrolling, so a keystroke could start a scroll loop; the three holes that fed it are closed.
- **Highlighting: `=>` is the arrow, and an escaped `=` does not close a highlight** (#176). The `=` opening `=>` no longer starts a highlight that reaches a later `=`, and `x =\= y` is left uncolored as the engine renders it.
- **Highlighting: abbreviation definitions and bold across a line break are scoped correctly** (#180). Abbreviation definitions at a container content column are recognized, a bold run carries its scope across a soft line break, and an unclosed bold run stops at a blank line.
- **Two snippets build the construct they are named for** (#172). The `div` snippet emitted `:::name`, which opens no container, and the raw-block snippet emitted a code fence rather than a raw block.

## [0.1.4] - 2026-08-27

### Added

- **Export to Markdown** (#168). The bundled engine exports ten converters and the extension reached one of them, so every other target it renders was unreachable. What lands on disk is the engine's Markdown, with no wrapper - the HTML export builds a standalone page around its output and Markdown has nothing to wrap.
- **Both exports are in the editor context menu** (#168). `carve.exportHtml` was declared but placed in no menu, so it was Command Palette only. Right-clicking a Carve document now offers the preview and both exports.

### Fixed

- **A done task is a drawn green check, not a greyed-out box** (#166). The engine emits the checkbox `disabled` - it is a rendered state, not a control - and a disabled box is painted by the browser in its own grey with `accent-color` ignored, so both states came out the same washed square. The box is drawn now: a bordered empty square, or a filled success square with a tick. The label is left readable, which also removes the `:not(:has(:is(ul, ol)))` carve-out the old strike needed to stop a finished parent striking its open children.

## [0.1.3] - 2026-08-27

### Added

- **The preview is styled by `@markup-carve/carve-css` 0.1.0** (#165). It hand-rolled its own stylesheet before, which is why it looked unlike the IntelliJ preview: the two were separately maintained approximations of the same design. The four layers - tokens, core, extensions and recipes - are bundled into `media/` and linked, and the scaffold now holds no color literal at all. Every `--carve-*` token is bound to the `--vscode-*` variable that means the same thing, so the document is themed by whatever theme the editor is wearing, and re-themed live when it changes, because VS Code rewrites those variables in place.

- **The seven documented recipe families render** (#165). `::: tree`, `::: cards`, `::: columns`, `::: steps`, `::: aside`, `{.lead}` with `{.badge}`, and the table modifiers `{.striped}` / `{.compact}` / `{.ok}` / `{.warn}` all carried their classes into the preview and met no CSS, so a tree was a plain list and a striped table a plain table. `recipes.css` is bundled and the preview body carries the `.carve` scope class every rule in the package keys off.

- **A code fence carries a copy button and shows its language at rest** (#165). The language pill existed but was `opacity: 0` until the pointer was over the block, so nothing said what a fence held; there was no copy button at all. Both now sit in a tool strip beside the code at 0.45, solid on hover or keyboard focus. The strip is a sibling of the `<pre>`, not a child, because a `<pre>` scrolls its own content and a child pinned to its corner slides out of view on exactly the long lines a reader wants to copy. The copy goes through the extension host and `vscode.env.clipboard`: a webview is an iframe without the `clipboard-write` permission policy, so `navigator.clipboard.writeText` rejects there and is kept only as the fallback for the exported HTML. Both outcomes are reported on the button.

- **Four more extensions are enabled: citations, wikilinks, autolink and external links** (#165). The preview enabled eight where the docs playground enables thirteen, and nothing kept the two in step. `citations` is the one that mattered: it changes the parse rather than the render, so `[@key]` produced no citation node at all and the whole construct was unreachable here while it worked in the playground. `headingPermalinks` stays off deliberately - the paragraph anchors are noise in an editor preview, which nobody deep-links into - and that decision is recorded next to the list so it is not closed as a gap. Every extension the pinned engine exports must now be classified as enabled or excluded-with-a-reason, which is what stops the set drifting again.

- **A reference image is highlighted as an image** (#151, markup-carve/carve-grammars#307). `![alt][ref]` and the collapsed `![alt][]` had no rule, so they fell through to the reference-LINK rule: the `!` stayed prose and the alt text carried a link title scope, so the output said the document held a link where it holds an image.
- **A cross-reference with auto text is highlighted** (#151, markup-carve/carve-grammars#308). `</#id>` had no rule, and because the id begins with `#` the tag rule claimed it, so every crossref colored as a hashtag.
- **The braced highlight `{=text=}` has a rule of its own** (#151). The forced-emphasis context carried the other four braced spellings; what stood in for the fifth was the bare `=` rule matching the run inside the braces, which scoped nothing at all once the content held a delimiter (`{=a=b=}`).
- **The delimited inline comment `{% ... %}` is highlighted** (#147, markup-carve/carve#1239). The payload is scoped as a comment whole, in paragraphs and in table cells, so emphasis and attribute markers inside it no longer highlight.

### Changed

- **The bundled engine is carve 0.1.5 and the language server carve-lsp 0.1.4** (#163, #156). Both were pinned to commits that named no release, so the extension shipped 0.1.4 of the engine and 0.1.3 of the server. The preview, the export and the language server now render every one of the 1538 corpus documents byte-identically to the spec, from one shared copy of the engine.
- **The extension watches and exports `.crv` only** (#148). It is the one Carve extension, so the language server's file watcher no longer globs `.carve`, and the HTML export strips only `.crv` when it proposes a filename.

### Fixed

- **A code block is one flat surface instead of a white slab** (#165). The highlight.js themes paint the inner element themselves - `.hljs { background: #fff; padding: 1em }` - so a hardcoded white rectangle with its own padding sat inside the `pre`'s themed padding. In a light theme that was an inset frame; in a dark theme the code block was a white slab, which made it a dark-mode defect rather than a cosmetic one. carve-css resets the inner element, and the reset wins because the highlight themes are linked ahead of it. The link order is now pinned by a test.

- **A tab set and a code group show one panel and switch between them** (#165). They had CSS but no behavior: every panel rendered stacked and the tabs were inert labels. No script was needed - the extensions emit the CSS-only shape, a hidden radio per tab with a bound label - only a selector matching the order the engine emits, which is all the controls and then all the panels. carve-css 0.1.0 pairs a panel with the label immediately before it, which against that order matches nothing on the first tab and the *first* panel on the second, so selecting tab two revealed tab one. Panels are now paired with their own radio by position, and the radios stay focusable so the construct is keyboard reachable.

- **A finished task item is tellable from an unfinished one** (#165). Both states rendered as the same greyed box, because the engine emits the checkbox disabled and nothing distinguished them further. A done item's label now goes soft and struck. The strike is withheld from an item carrying a nested list, since a text decoration set on a block box propagates into every descendant and CSS gives the descendant no way to take it back - a finished parent does not finish its children.

- **The preview follows a theme switch while it is open** (#165). Color follows on its own now that the tokens are bound to the editor's variables, but the highlight.js stylesheet and mermaid are not CSS: mermaid bakes its palette into the SVG it has already emitted. Both are re-applied when the editor theme changes, so code and diagrams no longer keep the old theme until something else forces a re-render. High contrast is treated explicitly - the borders take the theme's contrast border, and the tints stay, because in `tr.ok` versus `tr.warn` and in a toned badge the tint is the only signal there is.

- **A colon fence's marker separator is a run of spaces** (#162). `:::note` highlighted as a container where the engine renders a paragraph; only `::: note` opens one.
- **A caption marker followed only by spaces is not a caption** (#146, markup-carve/carve#1583). The separator after `^` is a run and none of it is content, but the rule let the run give a space back so the content capture could take it, so `^   ` highlighted as a caption whose text was a single space where the engine renders a paragraph. A tab after the separator stays content.
- **A caption inside a block quote is highlighted** (#146, markup-carve/carve#1564). `> ^ cap` carried no caption scope at all: the caption rule is anchored on a column-0 or indented `^`, and the quote's own match has already consumed `> ` by the time the line is scanned.
- **A footnote definition no longer highlights as a link reference definition** (#151, markup-carve/carve-grammars#307). The rule was right and every scope on it named the other construct, so `[^a]: note text` scoped the whole line as a link reference definition and colored `note`, the first word of the prose, as a URL. The body has no destination scope now.
- **A `{% ... %}` comment and a `{# ... #}` editorial comment spanning a line break are one comment** (#151, markup-carve/carve-grammars#320). Both were line-bounded, so a comment written across a break was not recognized at all and the markup inside it colored.
- **An unpartnered verbatim run is a code span to the end of its paragraph,** as it is in the engine, instead of leaving the rest of the paragraph live markup (#151, markup-carve/carve-grammars#320). The same rule closes a code span opened on one line and closed on the next, which nothing scoped before.
- **A code fence closes on its own character, at its own length or wider** (#153, #152). The closer carried no backreference to the opener, so any delimiter line closed any block: a tilde fence holding a backtick sample ended at the sample and colored the rest of its verbatim body as live markup. A fence holding a fence is what every document describing Carve in Carve is made of.
- **The doubled runs are the arrows, and a bare `=>` is not one** (#154, markup-carve/carve-grammars#324). `-->` and `==>` had no rule and were mis-split by the shorter dash runs matched ahead of them, while `=>`, which the language keeps literal, was the one run the grammar highlighted. Removing it unmasks a pre-existing over-match in the highlight rule, tracked in markup-carve/carve-grammars#325.

## [0.1.2] - 2026-08-19

### Added

- **The attribute production accepts the language attribute** (#105). `{:fr}` is
  sugar for `lang=`, so `[Le Bon Usage]{:fr}` highlights as an attribute rather
  than as prose with stray punctuation.

- **A bare `::: figure` opener is a composite figure, not an admonition** (markup-carve/carve#1215, ported from markup-carve/carve-grammars#223). PART 9 §4c reserves the kind word `figure` among the `:::` types: the fence, its separator, the word, and nothing else is one figure of ordered panels. The same opener carrying a quoted title or a `[label]` is not that production at all and stays the generic container it has always been, with both preserved. Before this the two coloured identically, so the editor could not show which reading a line had - and the whole distinction sits in the tail of one line.

  The opener now carries `markup.other.figure-group.carve`, with `punctuation.definition.figure-group.carve` on the fence and `entity.name.type.figure-group.carve` on the kind word, so a theme can tell the two apart. The separator is a space run and never a tab (`:::<TAB>figure` renders as a paragraph), which is narrower than the generic div rule beside it; a tab-separated opener falls through to that rule and reads exactly as it did.

  The group caption needed no rule: it is an ordinary `^ ` line below the closing fence, which the caption pattern already claims at document level and inside every container body. Known limitation, shared with the flat `:::` rule it sits beside: groups do not nest, but a per-line `match` has no notion of being inside one, so a bare `::: figure` inside an open group still colours as a group. Eight opener spellings and the caption lines around them are pinned in `tests/fixtures/composite-figures.crv`, both outcomes.

### Fixed

- **A colon-leading unquoted value is not a language attribute** (#106). `{k::v}`
  was read as one, so an ordinary value beginning with a colon coloured wrong.
- **A trailing backslash is a hard break, and the grammar had no rule for it**
  (#119). It highlighted as an escape of the newline, which is not what it means.
- **A comment fence opened on a list marker line hides its body** (#114), and the
  same on a block-quote marker line (#116). The body coloured as live markup, so
  a commented-out block looked active in the editor.
- **A quote on a list item's marker line takes the rest of that line** (#126).
- **Container grammar boundaries** (#142).

- **Five block rules were unreachable behind a container prefix** (#127, #128, #129, #130, #131). A heading, a code fence, a table row and a thematic break all scoped only at column 0, so none of them reached a list item's marker line, its body column, or a quote - and the thematic break was not silent but scoped as an em dash. The fence gap also left the code block's body tokenized as live markup. A comment fence opened on a NESTED marker line ended only at column 0, which a nested line never reaches, so it swallowed its own sibling item.

## [0.1.1] - 2026-08-11

### Changed

- **A bracketed run is a span only when a real attribute block follows it** (markup-carve/carve#870). The rule looked ahead for a brace and nothing more, so `[a]{xlink:href=u}` colored as a span where every engine renders the whole line as literal text: an attribute name admits no colon, and a block that fails that rule is not an attribute block. The lookahead now requires the same block the attribute rule matches, including the empty `{}` form that is valid only when glued to a preceding `]`. Valid spans - `[a]{.c}`, `[a]{k=v.w}`, `[a]{disabled}` - are unchanged.

- **A list item's content column decides whether an indented definition is one** (#61, ported from markup-carve/carve-grammars#94). A link or footnote reference definition indented under a list item scoped as a definition at any indent, because the rule allowed leading whitespace and nothing in the grammar knew where the item's content started. `- - a` over ` [^f]: x` therefore coloured as inert markup that resolves a reference, where the corpus renders it as the item's own text.

  List items, task items and footnote definitions are now `begin`/`end` containers that close on the first nonblank line indented below their own content column, and the document-level definition rule narrowed to flush-left, so an indented definition is reachable only through a container that has already established the line sits at or beyond that column. The column is the marker's actual width - `- a` puts it at 2, `-   a` at 4, `10. a` at 4 - measured against carve-php and carve-js rather than assumed, which is also how the two exceptions were found: a task item's body is two columns in whatever its separator is, and so is a footnote body's. A link reference definition gets no container at all, because it has no body: an indented definition under one is a paragraph.

  Exact for bullets at any indent and separator width, for task items and footnote bodies, and for ordered markers one to five characters wide; approximate for wider markers and for the attribute-glued forms, whose width is not whitespace and cannot be counted - both hold the container open a column or two too long rather than closing it early. A definition indented PAST the content column is still scoped, where the language folds it into the item's text; that limit is unchanged from before and shared with carve-grammars.

  Corpus `a-definition-below-every-content-column-folds-as-text` moves from `skip` to `covered`, which is what its skip reason asked for, and `tests/fixtures/definition-at-a-content-column.crv` pins the paired positive alongside it - the case that a flush-left-only rule would have broken silently.

- **A bullet glued to an attribute block is a marker, and both marker rules validate the payload** (markup-carve/carve-grammars#126). The ordered rule learned the glued form; the bullet rule beside it never did, so `-{#x} item`, `*{.c} item` and `-{title="a}b"} item` went uncoloured on lines that ARE list items. Corpus document `90-list-item-attributes` pinned the wrong answer, which a snapshot cannot report.

  Copying the ordered guard verbatim would have coloured `-{+a+} text` as a list, where it renders as a paragraph - `{+a+}` is an insertion span, not attributes. So the guard requires valid attribute syntax and both branches share it; the ordered rule had the same hole. Identifiers are strict (PART 9 §14) and admit no colon, matching carve-js. The guard is a lookahead rather than a consuming group, so the attribute rule keeps the block.

  Known limitation, shared with every Carve TextMate grammar: the checkbox after a glued block (`-{.c} [x] done`) is not scoped; the bullet is. Twelve shapes are pinned in `tests/fixtures/bullet-glued-attributes.crv`, both outcomes.

- **A mixed-case roman run is not an ordered marker** (markup-carve/carve-grammars#118). The rule spelled a roman run as one class, `[ivxlcdmIVXLCDM]+`, which matches any mixture of the two cases - so `Vim. text`, `Mix. text` and `Ix. text` coloured as lists where carve-js renders paragraphs. Those are the shape of a word starting a sentence, which is the risk the rule was written to avoid: it names `Note.` as the case to keep literal, and `Note` falls outside the class while `Vim` does not. Not a length rule - `mix.`, `civil.` and `did.` DO open lists, and so do `ivx.` and `IVX.` - so the fix is two classes. Eleven spellings are pinned in `tests/fixtures/roman-ordered-markers.crv`, both outcomes.

- **An ordered marker glued to an attribute block needs content after it too** (markup-carve/carve-grammars#85). `1.{#x}` renders as a paragraph and `1.{#x} item` as a list item; the grammar scoped the marker in both, because the guard was `(?= |\{)` and any brace satisfied it, so MARKER REQUIRES CONTENT never reached past the block. The fix spells the attribute block out in full rather than skipping it: the block is not brace-balanced text, so a `\{[^}]*\}` run stops at a `}` inside a quoted value and rejects `1.{title="a}b"} item`, which is a valid item. Nine shapes are pinned in `tests/fixtures/marker-requires-content.crv`, both outcomes, including a `}` inside either quote style, an escaped quote in a value, and two glued blocks (a paragraph even with content after them).

- **A run of spaces is not heading content** (#46). `#` followed by two spaces scoped as a heading, because the rule's `.+` matches them; carve-rs renders it `<p>#</p>`. Found by a shared block battery, now vendored here and run against this grammar, so a rule fixed upstream and missed here fails a test instead of shipping.
- **A marker alone on its line is prose** (#44). MARKER REQUIRES CONTENT (markup-carve/carve#513) was in the rules already, written `\s+`, and `\s` matches the line's own newline - so the requirement never bit. `-`, `- `, `1.`, `1. `, `::` and `:: ` all scoped as markers where carve-rs renders every one as a paragraph. The guard is a line-end lookahead rather than `(?=\S)`, because only spaces and tabs separate a marker from its content: `#  Title` with a leading no-break space is still a heading. `- [ ] ` with nothing after it is a plain bullet holding the literal `[ ]`, not a checkbox.
- **A blockquote marker takes a space** (#42). markup-carve/carve#525 made the separator mandatory; the bundled grammar still matched `^\s*(>+)\s?`, so the editor colored lines the language calls prose. Verified against carve-rs: `>no space`, `>>x`, `>> x` and `>\tx` all render as paragraphs, `>>` is not a nested marker (that is `> > x`, a space per marker), and a tab does not separate. The spec pin moved 10 commits in the same change, which is what surfaced it.
- **The spec submodule is current again** (#37). It sat at 392 corpus documents while the spec had 529, so the coverage matrix and the snapshot suite were measuring a July language. Fifty-five new categories are classified: `symbols` and `inline-literal` are snapshot-covered (they are the only ones producing `constant.language.symbol` and `markup.raw.inline.literal` scopes), the other 49 are skipped with a reason naming the covered representative that already pins their tokens. Three entries were upstream renames, not removals: `emoji` -> `symbols`, `multi-line-headings` -> `single-line-headings`, `link-destination-stops-at-the-first-parenthesis` -> `link-destination-parentheses-balance`. No existing golden's tokens changed.

### Added

- Syntax highlighting for the inline literal `` !`…` `` (#25): a `!` before a verbatim backtick span, which renders as escaped prose rather than code.
- Syntax highlighting for inline footnotes `^[content]`, which had no rule at all. Its content is inline-parsed per the spec, so nested emphasis and code still highlight, a backslash escape such as `^[a \] b]` no longer terminates the span early, and the span is bounded to one line so an unclosed `^[` cannot leak. Table cells reach the rule too.
- The task-list marker now accepts every documented state. Only `[ ]`, `[x]` and `[X]` were recognized; the spec also defines `[-]`, `[_]`, `[>]` and `[?]`.

### Fixed

- Bare `*` and `~` emphasis no longer highlight intraword. The rules carried the word-boundary guard for `/`, `_` and `=` but not for `*` or `~`, so `foo*bar*baz` and `foo~bar~baz` highlighted as emphasis; the spec applies the restriction to every bare delimiter and the corpus pins both strings as literal.
- Symbols now honor the boundary rule. `:name:` matched with no left-boundary guard and allowed a leading underscore, so `a:b:c`, `10:30:` and `:_bad:` were wrongly highlighted; `(:tada:)`, `:+1:` and `:-1:` still parse.
- A quoted attribute value containing an escaped quote is scoped in full. `{title="a\"b"}` scoped only `"a\"`, leaving the rest of the value unstyled.
- Table cells now highlight the sigil-prefixed verbatim constructs. The table-row pattern list included `#inline-code` but omitted `#inline-literal`, `#math` and `#raw-inline`, so `` | !`x` | ``, `` | $`x` | `` and `` | `x`{=html} | `` were left unscoped inside a table.
- An escaped `\^[` is no longer highlighted as a footnote. A table cell does not include the escape rule that guards the opener at top level, so reaching the footnote rule from a cell made the documented literal form `\^[x]` scope as a real footnote. The opener now carries a negative lookbehind.
- A table continuation row must end with a pipe. The marker rule matched `^(+)(.*)$`, so a bare `+` continuation belonging to a block quote, definition list, list item or footnote was scoped as a table continuation; the corpus shows a table continuation row ends with a pipe (`+ cont |`).
- Table cells now highlight citations, mentions, tags and symbols. `#citations` and `#mentions-tags` were missing from the table-row pattern list, so `| [key] |`, `| user |`, `| #tag |` and `| :tada: |` were left unscoped inside a table.
- An unclosed `` !` `` or `` $` `` opener no longer leaks its highlighting into the rest of the document. Both rules used `begin`/`end`, so the scope stayed open until the next matching backtick run anywhere later in the file; they are now closed-span `match` rules with a run-length backreference, matching how inline code already worked.

## [0.1.0] - 2026-07-15

First release.

### Features

- Syntax highlighting for Carve (`.crv` / `.carve`) via a TextMate grammar: headings, inline markup, links, code fences with headers/labels, tables (including alignment colons), definition lists, fenced divs and admonitions, list and continuation markers, math, footnotes, citations, and code callouts.
- Live HTML preview (**Carve: Open Preview**) with editor scroll sync and caret tracking. The preview enables the interactive renderer extensions: mermaid diagrams, Chart.js charts, KaTeX math, `:::details` / `:::spoiler` disclosures, tabs, and code groups. Task lists, code-block language labels, tables, and admonitions are styled to match.
- Language server integration (diagnostics, hover, document symbols) via the bundled `@markup-carve/carve-lsp`.
- Export to a self-contained HTML document (**Carve: Export HTML**) and print (**Carve: Print Preview**).
