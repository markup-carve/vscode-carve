# Cloud report: vscode-carve patch points

Base: `origin/main` at a55003e. Branch: `cloud/b14-vscode`.

| Point | Result |
| --- | --- |
| 1. Grammar drift | Reproduced, fixed |
| 2. npm audit | Reproduced, fixed for the two named packages |
| 3. Failed kill | Reproduced, fixed |
| 4. Browser paste | Does not reproduce: the extension has no HTML paste. Nothing changed |
| 5. "Client is not running" | Does not reproduce. Nothing changed |

## 1. Grammar drift

Changed:

- `table_row` now cites the new fixture `table-rowspan`. Upstream leaves only the rowspan mark `^` to that rule, and `table-patterns` has none.
- `task_box_behind_attributes` is declared (covered by `lists`).
- Eight local rules that had no declaration are declared: seven grouped under an upstream rule, and `headings-attached-to-an-item` as local only, because upstream does not color it. New fixture: `blocks-behind-markers`.
- carve-grammars main has one more stale entry than 0.2.11, `braced_comment_in_strong`. It showed a real gap in our grammar: in `*a {% b %}* c*` the run closed at the star behind the comment. The engine renders `<strong>a * c</strong>`. The grammar now does the same. New fixture: `braced-comment-before-star`.
- `npm test` now runs both gated checks against the pinned carve-grammars package, so a stale declaration fails before the nightly run. This adds about 40 to 75 seconds to `test:workflows`.

Repro, with a clone of carve-grammars main in `$G`:

    CARVE_GRAMMARS_DIR=$G node tools/check-grammar-drift.mjs declarations
    CARVE_GRAMMARS_DIR=$G node tools/check-grammar-drift.mjs constructs

Before:

    Grammar declarations: 8 stale or incomplete.                                          (exit 1)
    Grammar constructs: 88 of 100 declaration(s) measured, 16 false (14 known, 2 new or stale).  (exit 1)
      ! upstream rule braced_comment_in_strong ... owns nothing in it
      ! upstream rule table_row declared covered by tables is declared against table-patterns, but table_row owns nothing in it

After:

    Grammar declarations: 0 stale or incomplete.                                          (exit 0)
    Grammar constructs: 97 of 109 declaration(s) measured, 14 false (14 known, 0 new or stale).  (exit 0)

Changelog: A star behind a space and a `{% comment %}` no longer ends bold text in the highlighting.

## 2. npm audit

brace-expansion 1.1.18, 2.1.4, 5.0.9 to 1.1.22, 2.1.8, 5.1.6. semver 5.7.2, 7.8.1 to 5.7.3, 7.8.6. Only `package-lock.json` changed. There is no unit test, because the check needs the registry; `npm audit` is the repro.

    npm audit
    before: 26 vulnerabilities (2 low, 6 moderate, 17 high, 1 critical)
    after:  24 vulnerabilities (2 low, 5 moderate, 16 high, 1 critical), brace-expansion and semver are gone

Changelog: Update brace-expansion and semver to versions without known vulnerabilities.

## 3. Failed kill of the language server

`restartLanguageServer` ignored every error of the stop, including a refused kill, and started the next server. Now a refused kill shows an error message and starts nothing. The next restart tries to end the old server first. A server that was killed but is slow to exit is waited for, as before. Errors of the server process before the kill do not count as a failed kill.

Repro: `node --test tests/host/server-process.test.mjs`

    before: not ok 4 - a server that cannot be killed keeps the next one from starting until it is gone
            (the next server ran as ["ok", 1], beside one old server)     7 pass, 1 fail
    after:  8 pass, 0 fail

The test simulates the refusal (EPERM event, `false` from `kill`); a real refusal by the system was not produced.

Changelog: A restart no longer starts a second language server when the old one cannot be stopped; it shows an error instead.

## 4. Paste from the browser: does not reproduce

The extension registers no paste or drop provider, reads no `text/html` from the clipboard, and carve-lsp has no paste code either. VS Code pastes the plain text, so no browser styles can arrive. Repro: `grep -rniE "DocumentPaste|DocumentDrop|PasteEdit|text/html" src package.json` finds nothing outside the tests.

Related, left alone: the command that imports an `.html` **file** does keep such styles, for example

    <p style="color: rgb(0,0,0); ...">Hi</p>   ->   {style="color: rgb(0,0,0); ..."}
    <b style="font-weight:normal;" id="docs-internal-guid-1">...   ->   *...*{#docs-internal-guid-1 style=font-weight:normal;}

In a file these can be the author's own styles, and the task names only pasting, so the rules of obsidian-carve were not ported.

## 5. "Client is not running": does not reproduce

Ran the built extension with the real `vscode-languageclient` and a scripted server that registers for configuration changes. 60 runs changed `carve.formatter` or `carve.includes.enabled` twice, 0 to 350 ms apart, with a fast and a slow server. 14 more runs put a restart 0 to 13 microtasks after a settings message. None logged "Client is not running". Each logged only `Server process exited with code 0.` for a replaced server. The changelog lists this as fixed in #523 and #529. Not tried in a real VS Code.

## Tests run on the final code

| Command | Result |
| --- | --- |
| `npm run test:unit` | 515 pass, 0 fail |
| `npm run test:workflows` | 44 pass, 0 fail |
| `test:grammar`, its parts run side by side | 1077 pass, 0 fail; caption contexts, 0.2 snapshots and fixtures exit 0 |
| `npm run test:corpus` | exit 0, 0 mismatches |
| `npm run test:preview` | 3 pass, 0 fail |
| `npm run typecheck`, `npm run check:themes`, `npm run build`, `npm run package` | pass |
| All gated steps of the "Grammar drift" workflow | exit 0 |

The repository has no lint script. No existing snapshot or expectation changed.

Not run: `npm run test:activation`. It downloads VS Code from update.code.visualstudio.com, which this network blocks.

## Time

Tokenizing 128 KB with the grammar, best of 4, before / after:

- ordinary document (a spec page, repeated): 1137 / 1137 ms
- the fixed input on repeated lines: 182 / 170 ms
- unclosed `{%` openers on repeated lines: 537 / 524 ms

One 32 KB line of unclosed openers: 110 / 96 ms. A first version of the rule took 1554 ms there; the final rule is linear, and a timing test holds it. A 32 KB line of glued comments (`{% b %}{% b %}...`) takes about 2.4 s both before and after.

Points 2 and 3 change no work that depends on document size.

## Comparison over the spec repository

HTML, formatted source and reports come from the bundled engine and server, which did not change, so they were not compared again. Only highlighting changed. The new rule needs `{%` followed by `%}*` on one line. All 1322 `.crv` and `.md` files of the pinned spec were searched for that, and none has it, so no difference is possible. The snapshots of the 0.2 conformance cases are unchanged.

## Points of the task that did not match

- Point 1 names two problems. The check showed eight undeclared local rules as well. `task_box_behind_attributes` was only reported, not what made the job red.
- Our TextMate grammar is its own, not a copy of carve-grammars, so there was no vendored grammar to update.
- Points 4 and 5 do not reproduce.

## Still open

- `npm audit` still names 24 packages, among them cross-spawn (critical) and undici (high). The task named only two.
- 188 upstream rules without a local counterpart are still reported. That part of the job does not fail it.
- 14 known false declarations remain in `tools/grammar-construct-baseline.json`.
- The activation test and a look at point 5 in a real VS Code.
- `CLOUD-REPORT.md` is not in `.vscodeignore`; remove it before a package is built for release.

DONE
