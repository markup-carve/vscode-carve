import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { chromium } from 'playwright-core'
import { previewDocument } from '../dist/preview.js'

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
