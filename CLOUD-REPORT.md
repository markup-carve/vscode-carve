# Report: vscode-carve, development dependencies, grammar declarations, test waits

Base: `origin/main` at 92820e2. Spec submodule b95d5dd (0.2.4), carve-grammars main f420238, pinned carve-grammars 0.2.11.

## What changed

| Commit | Content |
| --- | --- |
| b975b7c | In-range update of the development dependencies, Mermaid 11.16.1 to 11.17.2, new lock file test |
| b70f5f9 | vsce 3.9 to 4.1.1, its `minimatch` raised to 11 by an override |
| 4e37453 | KaTeX 0.17.0 to 0.19.6, new browser test that draws math with the bundled files |
| 5f0fe4a, 13bf2c4 | 14 grammar declarations settled, new fixture `rules-in-containers` |
| 7a3c24e | Tests wait for the event; speed tests compare growth instead of milliseconds |

5f0fe4a on its own fails one test ("the declarations hold for the pinned carve-grammars"): two entries named a local rule that does not own the text. 13bf2c4 corrects that. It was already pushed, so it is a second commit and not a rewritten one; squash the two when merging.

## 1. npm audit

Before: 24 packages (1 critical, 16 high, 5 moderate, 2 low). After: 2 (both low). `npm audit --omit=dev`: 0 before and after.

**In the published package, before**

- `node_modules/` in the package: none. `minimatch` 5.1.9 and `parse5` 8.1.1 are packaged, but those versions are not affected; the flagged copies belonged to vsce.
- `media/katex/`: KaTeX 0.17.0 (low). Fixed.
- `media/mermaid.min.js`: a prebuilt bundle that holds its own KaTeX (low) and its own DOMPurify. Updating `dompurify` in the lock file does not change that bundle. Its DOMPurify went from 3.4.0 to 3.4.12 with Mermaid 11.17.2. The advisories name versions up to 3.4.18 (fixed in 3.5.0), so **the DOMPurify inside the bundle is still affected, and `npm audit` does not show it**.

**Only in development tools** (what held them, all fixed)

- vsce: `cross-spawn`, `undici`, `cheerio`, `cheerio-select`, `css-select`, `css-what`, `domutils`, `htmlparser2`, `parse5` 7, `parse5-htmlparser2-tree-adapter`, `parse5-parser-stream`, `glob`, `minimatch` 10, `markdown-it`, `js-yaml`, `fast-uri`, `qs`, `@azure/identity`, `@azure/msal-node`, and vsce itself
- mermaid: `es-toolkit`, `dompurify` as installed packages

**Left**

- `katex` 0.16.47, held by `mermaid`, and `mermaid` itself for that reason. Every Mermaid 11 and 12 release is affected; only 13.0.0 is not.
- The DOMPurify 3.4.12 inside `mermaid.min.js`, as above.

Mermaid 13.0.0 was tried in the real preview page (real CSP, packaged files, light and dark) and **not** taken. All 12 diagram types drew without an error, but it no longer draws math in labels: `A["$$x^2$$"]` shows the source text. It also lays out and colors every diagram differently, also with its `classic` theme. An override of `katex` under `mermaid` would only silence the audit, since the prebuilt bundle stays as it is.

**Package before and after**

| | before | after |
| --- | --- | --- |
| files | 1244 | 1244 |
| .vsix | 8,265,258 bytes | 8,268,858 bytes |
| unpacked | 31,987,456 bytes | 31,997,300 bytes |

Changed content: `media/mermaid.min.js` 3,566,058 to 3,572,661; `media/katex/katex.min.js` 271,142 to 273,280; `katex.min.css` 23,826 to 24,793; `auto-render.min.js` 3,486 to 3,527; `dist/preview.js` (CDN versions in the HTML export, same size); `package.json` 23,191 to 23,286. `parse5` and `entities` moved from `node_modules/@markup-carve/carve/node_modules/` to `node_modules/` with the same content. Everything else is byte for byte the same.

KaTeX: 11 formulas have the same width and height before and after, with no error.

Not covered: `npx ovsx` in the release workflows is no dependency of this repository, so no lock file or audit covers it. `vsce publish` was not run; `--packagePath` and `--skip-duplicate` still exist in vsce 4, which needs Node 22 as the workflows use.

## 2. Grammar drift declarations

Before: 14 known false. After: 1. `declarations`, `constructs`, the fence-language table and `grammar-declarations-current` pass against carve-grammars main.

| Entry | Real state | Change |
| --- | --- | --- |
| `link_ref` | `wrapped-reference-label` holds it | cites it, entry removed |
| `critic_del` | `forced-emphasis` holds it | cites it, entry removed |
| `critic_comment`, `code_inline_multi` | `bare-emphasis-inline-content` holds them | cite it, entries removed |
| `list_item` | Wrong reason. The task box in `-{.c} [x]` is scoped. The cited fixture failed on `-{}`, which carve-grammars scopes as a list item. The spec makes it text (C2-I-028, C2-I-040), and so does this grammar. | cites `blocks-behind-markers`, entry removed |
| `abbreviation`, `heading_tag`, `heading_in_container`, `fenced_code_in_container`, both `block_comment_on_quote_...` | highlighted here, no fixture held them | new fixture `rules-in-containers`, entries removed |
| `admonition_in_group`, `blockquote_in_container` | as above, and the local rule was wrong too | new fixture; local rule is `caption-colon-tokenizer` and `block-quote-on-marker-line` |
| `attributes_multiline` | carve-grammars includes this rule nowhere, and an attribute block is one line (C2-I-028) | entry kept, reason corrected |

For carve-grammars: `attributes_multiline` is a dead rule, and `-{} a` is scoped as a list item.

No existing snapshot changed. The new snapshot was compared with the HTML of the engine.

## 3. Waiting times in the tests

| Place | Failed when | Now |
| --- | --- | --- |
| `tests/host/extension-host.mjs` `until` (5 s) | the condition came after 7 s | 30 s, by the clock |
| `tests/host/server-process.test.mjs` `started` (5 s) | the server took 6 s to start | 30 s, by the clock; test limits 20 s to 60 s, clean-up limit 8 s to 30 s |
| same file, "ends by itself" | the server took 900 ms to exit, so the extension killed it at 500 ms | its clock stands still until the server has exited |
| `tests/preview-active-row.test.mjs` (200 ms) | page timers came 600 ms late | waits for a page timer behind the one it depends on |
| `src/includes.test.ts` (5 s) | diagnostics came after 6 s | 30 s |
| `src/bundle.test.ts`, `src/color-picker.test.ts` (5 s) | clock 250 times slower | growth for 8 times the input, best of 4 runs |
| `src/list-indent.test.ts` (500 ms) | **did not reproduce** at 250 times slower; changed because one pause of 500 ms is enough to fail it | growth, as above |

Each was made slow on purpose: the old test failed and the new one passed, except where noted. The growth check has its own test with a fixed clock: it accepts linear and refuses quadratic work.

Looked at and left, because slowness cannot fail them:

- `tests/host/language-server.test.mjs` (40 ms) and the 100 ms wait in `server-process.test.mjs`: did not reproduce. Node fires the earlier timer first, however late both are.
- `tests/host/preview.test.mjs` (200 ms): waits for something that must not happen. On a slow machine it can miss a defect, but not fail.
- `tests/electron/suite.cjs` (40 ms): only spaces out the restarts.
- `tests/highlight-gaps.test.mjs`, `tests/inline-backtracking-time.test.mjs`: already compare growth or a ratio.
- `src/preview-carve-hljs.test.ts` (10 s), `tools/corpus-through-extension.mjs` (30 s): not below ten seconds.

## Tests

Run after `npm ci --ignore-scripts` and `npm run build`, as in CI, Node 22.24:

| Command | Result |
| --- | --- |
| `npm run check:themes`, `npm run typecheck` | pass |
| `npm run test:unit` | 516 pass, 0 fail (515 before) |
| `npm run test:workflows` | 60 pass, 0 fail (44 before) |
| `npm run test:grammar` | 1077 pass, 0 fail (1077 before); snapshots and fixtures pass |
| `npm run test:corpus` | pass, 0 unrecorded, 0 stale |
| `npm run test:preview` | 4 pass, 0 fail (3 before) |
| `vsce package` | pass |
| `npm run test:activation` | **not run**: packs the extension, then the download of VS Code from `update.code.visualstudio.com` is refused here |

The repository has no lint script.

## Repro

```
$ git show origin/main:package-lock.json > package-lock.json
$ node --test tests/dependency-advisories.test.mjs | grep -E '^(not ok|# (pass|fail))'
```

At b975b7c, with its 9 tests: `# pass 0`, `# fail 9`. With the new lock file: `# pass 9`, `# fail 0`. b70f5f9 adds 5 (5 fail against the lock file of b975b7c), 4e37453 adds 1 (fails against the lock file of b70f5f9).

```
$ CARVE_GRAMMARS_DIR=<carve-grammars> node tools/check-grammar-drift.mjs constructs | head -1
before: Grammar constructs: 97 of 109 declaration(s) measured, 14 false (14 known, 0 new or stale).
after:  Grammar constructs: 97 of 109 declaration(s) measured, 1 false (1 known, 0 new or stale).
```

## Output and time, before and after

- Preview and HTML export of all 1322 `.crv` and `.md` files of the spec: identical (2644 renderings, same hash, with the Mermaid and KaTeX version in the CDN links left out). That is the only difference.
- Formatted source and reports: not compared separately. The engine and the language server in the package are byte for byte the same, and `test:corpus` passes.
- HTML export of a 128 KB document (a short ordinary passage, repeated to 128 KB): 277 ms before, 307 ms after, best of 5, one run each. No rendering code changed, so this is noise.

## Changelog lines

- Ship KaTeX 0.19.6, which closes a way around its trust restrictions, and Mermaid 11.17.2, in the preview and the HTML export.

The other changes do not reach users.

## Points of the task that did not match

- "24 packages, cross-spawn critical, undici high": as stated.
- "14 entries describe a difference that is no difference": true for 13. The last one is a dead upstream rule with a wrong reason.
- Two waits and one limit did not fail on a slow machine, see part 3.

## Open

- Mermaid: the KaTeX and the DOMPurify inside its bundle. Needs a Mermaid 11 or 12 release with both updated, or a decision to take Mermaid 13 without math in labels.
- `npm run test:activation` has to run in CI.

DONE
