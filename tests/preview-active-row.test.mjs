import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { chromium } from 'playwright-core'
import { previewDocument, previewExtensions } from '../dist/preview.js'

const onPath = (process.env.PATH ?? '').split(delimiter).flatMap((dir) =>
  ['google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser', 'chrome', 'chrome.exe'].map((name) => join(dir, name)))
const chrome = [
  process.env.CHROME_BIN, chromium.executablePath(), ...onPath,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
    .filter(Boolean).map((dir) => join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe')),
]
  .find((path) => path && existsSync(path))

const assetNames = [
  'mermaid', 'chartJs', 'katexJs', 'katexCss', 'katexAutoRender', 'hljsJs', 'hljsCarveJs',
  'hljsDelimitedJs', 'hljsLightCss', 'hljsDarkCss', 'hljsTableCss', 'hljsCarveCss',
  'carveTokensCss', 'carveCoreCss', 'carveExtensionsCss', 'carveRecipesCss',
]
const assets = Object.fromEntries(assetNames.map((name) => [name, name.endsWith('Css') ? 'data:text/css,' : 'data:text/javascript,']))
const source = '= Heading\n\n- Item\n\n|= Name |= Qty |\n| Alpha | 1 |\n| Beta | 2 |\n\n```js\ncode\n```\n\n|= A |= B |\n| one | two |\n| ^ | ^ |\n'

test('active table markers leave every cell in its original column', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  assert.ok(chrome, 'CI requires Chrome or Chromium for the preview layout test')
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] })
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } })
    await page.setContent(previewDocument(source, { nonce: 'preview-test', cspSource: 'data:', assets }))
    await page.addStyleTag({ content: 'body { --vscode-editorCursor-foreground: #d33f49; --carve-accent-width: 3px; }' })
    await page.locator('table').first().evaluate((table) => {
      table.insertAdjacentHTML('afterbegin', '<colgroup><col><col></colgroup>')
      table.insertAdjacentHTML('afterbegin', '<caption>Results</caption>')
    })

    const measure = () => page.evaluate(() => [...document.querySelectorAll('table tr')].map((row) => ({
      count: row.cells.length,
      x: [...row.cells].map((cell) => cell.getBoundingClientRect().x),
    })))
    const original = await measure()
    assert.deepEqual(original.map((row) => row.count), [2, 2, 2, 2, 2, 0])

    for (const [line, selector] of [
      [5, 'table:first-of-type thead tr'],
      [6, 'table:first-of-type tbody tr:first-child'],
      [7, 'table:first-of-type tbody tr:last-child'],
    ]) {
      await page.evaluate((activeLine) => window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'highlightLine', line: activeLine },
      })), line)
      assert.equal(await page.locator(`${selector}.carve-active`).count(), 1)
      assert.equal(await page.locator(`${selector} > .carve-active-table-marker`).count(), 1)
      assert.deepEqual(await measure(), original, `table layout changed on line ${line}`)
    }

    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', {
      data: { type: 'highlightLine', line: 15 },
    })))
    const emptyRow = page.locator('table:last-of-type tbody tr:last-child')
    assert.equal(await page.locator('table:last-of-type tbody tr:last-child.carve-active-table-marker').count(), 1)
    assert.notEqual(await emptyRow.evaluate((row) => getComputedStyle(row).boxShadow), 'none')
    assert.deepEqual(await measure(), original, 'rowspan continuation changed table layout')

    // Cover table internals even when another renderer anchors one directly.
    for (const selector of ['table', 'caption', 'thead', 'tbody', 'tr', 'td', 'th', 'colgroup', 'col']) {
      await page.evaluate((tag) => {
        const table = document.querySelector('table')
        const target = tag === 'table' ? table : table.querySelector(tag)
        if (!target) throw new Error(`${tag} is missing from the test table`)
        const oldLine = target.getAttribute('data-source-line')
        target.setAttribute('data-source-line', '20')
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'highlightLine', line: 20 } }))
        if (!target.classList.contains('carve-active')) throw new Error(`${tag} was not activated`)
        if (getComputedStyle(target, '::before').content !== 'none') throw new Error(`${tag} creates a marker pseudo element`)
        if (document.querySelectorAll('.carve-active-table-marker').length !== 1) throw new Error(`${tag} has no unique table marker`)
        if (oldLine === null) target.removeAttribute('data-source-line')
        else target.setAttribute('data-source-line', oldLine)
      }, selector)
      assert.deepEqual(await measure(), original, `table layout changed on ${selector}`)
    }

    for (const [line, selector] of [[1, 'h1'], [3, 'li'], [9, 'pre']]) {
      await page.evaluate((activeLine) => window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'highlightLine', line: activeLine },
      })), line)
      assert.equal(await page.locator(`${selector}.carve-active`).count(), 1)
      assert.equal(await page.locator(`${selector}.carve-active`).evaluate((element) => getComputedStyle(element, '::before').content), '""')
    }
  } finally {
    await browser.close()
  }
})

test('scroll sync places included blocks at their directive', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const { parseWithDiagnostics } = await import('@markup-carve/carve')
  const files = {
    'one.crv': '# One\n\nChild two.\n\n[^n]: Note.\n\n- a[^n]\n- b\n\n{{ deep.crv }}\n',
    'deep.crv': 'Deep one.\n\nDeep two.\n',
  }
  const parent = 'Parent one.\n\n{{ one.crv }}\n\nParent five.\n\n> {{ deep.crv }}\n\nParent nine.\n\n:::: tabs\n::: tab "A"\nShown.\n:::\n::: tab "B"\nHidden.\n:::\n::::\n'
  const { tree } = parseWithDiagnostics(parent, {
    positions: true,
    extensions: previewExtensions().extensions,
    includes: { file: 'book.crv', resolver: ({ path }) => ({ text: files[path], id: path }) },
  })
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] })
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 200 } })
    await page.addInitScript(() => { window.sent = []; window.acquireVsCodeApi = () => ({ postMessage: (message) => window.sent.push(message) }) })
    await page.goto('about:blank')
    await page.setContent(previewDocument(parent, { nonce: 'n', cspSource: 'data:', assets, render: { document: tree } }))
    await page.addStyleTag({ content: 'main > *, section > * { min-height: 150px } main { padding-bottom: 600px } .tab-panel + .tab-panel { display: none }' })
    const send = (type, line) => page.evaluate((data) => window.dispatchEvent(new MessageEvent('message', { data })), { type, line })
    const active = async (line) => {
      await send('highlightLine', line)
      return page.locator('.carve-active').innerText()
    }
    assert.equal(await active(1), 'Parent one.')
    assert.equal(await active(2), 'Parent one.')
    assert.equal(await active(3), 'One')
    assert.equal(await active(4), 'One')
    assert.equal(await active(5), 'Parent five.')
    assert.equal(await active(7), 'Deep one.')
    assert.equal(await active(9), 'Parent nine.')
    const child = page.getByText('Child two.')
    assert.equal(await child.getAttribute('data-source-line'), '3', 'the child keeps its own line')
    assert.equal(await child.getAttribute('data-parent-line'), '3')
    assert.equal(await page.getByText('Deep two.').first().getAttribute('data-parent-line'), '3', 'a nested include belongs to the outer directive')

    const top = (text) => page.getByText(text, { exact: true }).evaluate((el) => Math.abs(Math.round(el.getBoundingClientRect().top)))
    await send('scrollToLine', 5)
    assert.equal(await top('Parent five.'), 0)
    await send('scrollToLine', 3)
    assert.equal(await top('One'), 0)

    // The other direction: a view anywhere inside the included text reports its directive.
    // The preview ignores the scrolling it caused for 150 ms; a timer set now fires after that one.
    await page.evaluate(() => new Promise((done) => setTimeout(done, 150)))
    // Before the footnote of the include, which stands last, the line does not run back to the directive.
    for (const [text, line, into = 1] of [['One', 3], ['Child two.', 3], ['Deep two.', 3], ['Parent five.', 5], ['Shown.', 13, 60]]) {
      await page.evaluate(() => { window.sent = [] })
      await page.getByText(text, { exact: true }).first().evaluate((el, by) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY + by), into)
      await page.waitForFunction(() => window.sent.length > 0)
      assert.equal((await page.evaluate(() => window.sent.at(-1))).line, line, text)
    }
  } finally {
    await browser.close()
  }
})

test('the view stays on a paragraph until it ends when a closed tab follows', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const hidden = Array.from({ length: 40 }, (_, i) => `Hidden ${i}.\n`).join('\n')
  const text = `First.\n\n:::: tabs\n::: tab "A"\nShown.\n:::\n::: tab "B"\n${hidden}:::\n::::\n\nAfter.\n\nLast.\n`
  const after = text.split('\n').indexOf('After.') + 1
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] })
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 200 } })
    await page.addInitScript(() => { window.sent = []; window.acquireVsCodeApi = () => ({ postMessage: (message) => window.sent.push(message) }) })
    await page.goto('about:blank')
    await page.setContent(previewDocument(text, { nonce: 'n', cspSource: 'data:', assets }))
    await page.addStyleTag({ content: 'main p { min-height: 200px } main { padding-bottom: 600px } .tab-panel + .tab-panel { display: none }' })
    const lineAt = async (name, into) => {
      await page.evaluate(() => { window.sent = [] })
      await page.getByText(name, { exact: true }).evaluate((el, by) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY + by), into)
      await page.waitForFunction(() => window.sent.length > 0)
      return page.evaluate(() => window.sent.at(-1).line)
    }
    assert.equal(await lineAt('Shown.', 5), 5)
    const end = await lineAt('Shown.', 190)
    assert.ok(end >= 5 && end <= 7, `line ${end} belongs to the closed tab`)
    assert.equal(await lineAt('After.', 1), after)
    assert.equal(await lineAt('After.', 120), after + 1, 'between two visible blocks the line still moves on')
  } finally {
    await browser.close()
  }
})

test('the bundled KaTeX draws the math of the preview', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const bundled = (name) => `data:text/javascript;base64,${readFileSync(new URL(`../media/katex/${name}`, import.meta.url)).toString('base64')}`
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] })
  try {
    const page = await browser.newPage()
    await page.setContent(previewDocument('Inline $`x^2` and\n\n$$`\\frac{a}{b}`\n', {
      nonce: 'n', cspSource: 'data:', assets: { ...assets, katexJs: bundled('katex.min.js'), katexAutoRender: bundled('auto-render.min.js') },
    }))
    assert.equal(await page.locator('.katex').count(), 2)
    assert.equal(await page.locator('.katex-display .mfrac').count(), 1)
    assert.equal(await page.locator('.katex-error').count(), 0)
  } finally {
    await browser.close()
  }
})
