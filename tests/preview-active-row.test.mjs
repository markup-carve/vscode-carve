import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { exportHtmlDocument, previewDocument, previewExtensions } from '../dist/preview.js'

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

const CDN = 'https://cdn.jsdelivr.net/npm/'
const packaged = {
  mermaid: 'mermaid/dist/mermaid.min.js', chartJs: 'chart.js/dist/chart.umd.min.js', katexJs: 'katex/dist/katex.min.js',
  katexCss: 'katex/dist/katex.min.css', katexAutoRender: 'katex/dist/contrib/auto-render.min.js',
  carveTokensCss: '@markup-carve/carve-css/src/tokens.css', carveCoreCss: '@markup-carve/carve-css/src/core.css',
  carveExtensionsCss: '@markup-carve/carve-css/src/extensions.css', carveRecipesCss: '@markup-carve/carve-css/src/recipes.css',
}
const realAssets = { ...assets, ...Object.fromEntries(Object.entries(packaged).map(([name, file]) => [name, CDN + file])) }

/** The preview and the exported page of `text`, each with its libraries served from node_modules. */
async function withPages(text, check) {
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] })
  try {
    for (const [name, html] of [
      ['preview', previewDocument(text, { nonce: 'n', cspSource: 'https:', assets: realAssets })],
      ['export', exportHtmlDocument(text)],
    ]) {
      const page = await browser.newPage({ viewport: { width: 900, height: 400 } })
      await page.route(`${CDN}**`, (route) => {
        const file = new URL(route.request().url()).pathname.slice('/npm/'.length).replace(/(.)@[\d.]+\//, '$1/')
        const path = new URL(`../node_modules/${file}`, import.meta.url)
        return existsSync(path) ? route.fulfill({ path: fileURLToPath(path) }) : route.abort()
      })
      await page.addInitScript(() => { window.sent = []; window.acquireVsCodeApi = () => ({ postMessage: (message) => window.sent.push(message) }) })
      await page.goto('about:blank')
      await page.setContent(html)
      await check(page, name)
      await page.close()
    }
  } finally {
    await browser.close()
  }
}

test('only math is typeset, and a diagram keeps its id, title and role', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const text = 'The regex \\\\(abc\\\\) matches $`x^2`, see [map](#flow).\n\n$$`y`\n\nThe $`z`{role="img" aria-label="The unknown"}.\n\n{#flow .wide data-processed=no}\n```mermaid "Route"\ngraph LR\nA-->B\n```\n'
  await withPages(text, async (page, name) => {
    assert.equal(await page.locator('.katex').count(), 3, name)
    assert.match(await page.locator('main p').first().innerText(), /regex \\\(abc\\\) matches/, name)
    const diagram = page.locator('#flow')
    await diagram.locator('svg').waitFor()
    assert.deepEqual(await diagram.evaluate((el) => [el.tagName, el.title, el.getAttribute('role'), el.getAttribute('aria-label'), el.className]),
      ['DIV', 'Route', 'img', 'mermaid', 'mermaid wide'], name)
  })
})

test('one panel of a tabs or code group shows, and paper shows them all', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const many = Array.from({ length: 26 }, (_, i) => `::: tab "T${i}"\nmany ${i}\n:::`).join('\n')
  const text = `:::: tabs\n::: tab "Install"\nrun it\n:::\n::: tab "Use"\ncall it\n:::\n::::\n\n::: code-group\n\`\`\`js "a"\none\n\`\`\`\n\`\`\`php "b"\ntwo\n\`\`\`\n:::\n\n:::: tabs\n${many}\n::::\n`
  await withPages(text, async (page, name) => {
    const panels = () => page.locator('.tab-panel, .code-group-panel').evaluateAll((all) =>
      all.filter((el) => el.getClientRects().length > 0).map((el) => (el.querySelector('code') ?? el).textContent.trim()))
    assert.deepEqual(await panels(), ['run it', 'one', 'many 0'], name)
    await page.getByText('Use', { exact: true }).click()
    await page.getByText('b', { exact: true }).click()
    await page.getByText('T11', { exact: true }).click()
    assert.deepEqual(await panels(), ['call it', 'two', 'many 11'], name)
    if (name !== 'export') return
    await page.emulateMedia({ media: 'print' })
    assert.equal((await panels()).length, 30)
  })
})

test('a diagram in a closed tab is drawn at its size, and a link opens the tab of its target', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const diagram = '```mermaid\ngraph LR\nFirst-->Second\n```'
  const text = `[Go](#deep)\n\n:::: tabs\n::: tab "A"\n${diagram}\n:::\n::: tab "B"\n${diagram}\n\n= Deep\n\n{#deep}\nDeep text.\n:::\n::::\n`
  await withPages(text, async (page, name) => {
    await page.locator('.mermaid svg').nth(1).waitFor({ state: 'attached' })
    await page.waitForFunction(() => [...document.querySelectorAll('.tab-panel')].every((el) => !el.getAttribute('style')))
    const boxes = await page.locator('.mermaid svg').evaluateAll((all) => all.map((el) => el.getAttribute('viewBox')))
    assert.equal(boxes[1], boxes[0], name)
    assert.equal(await page.locator('#deep').isVisible(), false, name)
    // VS Code takes the click and leaves the address as it is.
    if (name === 'preview') await page.evaluate(() => window.addEventListener('click', (event) => { if (event.target.closest('a')) event.preventDefault() }, true))
    for (let round = 0; round < 2; round++) {
      await page.getByText('Go', { exact: true }).click()
      await page.locator('#deep').waitFor()
      await page.getByText('A', { exact: true }).click()
      assert.equal(await page.locator('#deep').isVisible(), false, name)
    }
  })
})

test('a link that opens elsewhere leaves the tabs of its own page alone', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const text = '[Blank](#deep){target="_blank"} [Plain](#deep)\n\n:::: tabs\n::: tab "A"\nShown.\n:::\n::: tab "B"\n{#deep}\nHidden.\n:::\n::::\n'
  await withPages(text, async (page, name) => {
    // The page keeps its address, so only the handler for clicks can open the tab.
    await page.evaluate(() => window.addEventListener('click', (event) => { if (event.target.closest('a')) event.preventDefault() }, true))
    const click = (link, init) => page.evaluate(([link, init]) => {
      const target = [...document.querySelectorAll('a')].find((el) => el.textContent === link)
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
      return new Promise((done) => setTimeout(() => done(document.getElementById('deep').checkVisibility()), 20))
    }, [link, init])
    assert.equal(await click('Blank', {}), false, name)
    for (const key of ['ctrlKey', 'metaKey', 'shiftKey']) assert.equal(await click('Plain', { [key]: true }), false, `${name}: ${key}`)
    assert.equal(await click('Plain', { button: 1 }), false, `${name}: middle`)
    assert.equal(await click('Plain', {}), true, name)
  })
})

test('the cursor finds a paragraph whatever data attributes it has', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  await withPages('Before.\n\n{#example data-drawing=yes}\nText.\n', async (page, name) => {
    if (name !== 'preview') return
    assert.equal(await page.evaluate(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'highlightLine', line: 3 } }))
      return document.querySelector('.carve-active')?.textContent
    }), 'Text.')
  })
})

test('a closed tab stays closed for the cursor while its diagram is drawn', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const text = ':::: tabs\n::: tab "A"\nShown.\n:::\n::: tab "B"\nHidden.\n\n```mermaid\ngraph LR\nA-->B\n```\n:::\n::::\n'
  await withPages(text, async (page, name) => {
    if (name !== 'preview') return
    await page.waitForFunction(() => document.querySelector('pre.mermaid svg, .mermaid svg') && !document.querySelector('[style*="height:0"], [style*="height: 0"]'))
    const active = await page.evaluate(() => {
      window.mermaid.run = () => new Promise(() => {})
      document.body.classList.add('vscode-dark')
      return new Promise((done) => setTimeout(() => {
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'highlightLine', line: 6 } }))
        done([document.querySelectorAll('[style*="height: 0"]').length, document.querySelector('.carve-active')?.className.split(' ')[0]])
      }))
    })
    assert.deepEqual(active, [1, 'tabs'])
  })
})

test('the preview stays at a closed tab for every line in it', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const text = `Top.\n\n:::: tabs\n::: tab "A"\nShown.\n:::\n::: tab "B"\n\`\`\`\n${'code\n'.repeat(20)}\`\`\`\n:::\n::::\n\nAfter.\n`
  await withPages(text, async (page, name) => {
    if (name !== 'preview') return
    await page.addStyleTag({ content: 'main p { min-height: 300px } main { padding-bottom: 900px }' })
    for (const line of [8, 15, 25]) {
      await page.evaluate((data) => window.dispatchEvent(new MessageEvent('message', { data })), { type: 'scrollToLine', line })
      assert.ok(await page.locator('.tabs').evaluate((el) => Math.abs(el.getBoundingClientRect().top)) < 2, `line ${line}`)
    }
  })
})

test('a line inside closed details maps to the details block', async (t) => {
  if (!chrome && !process.env.CI) return t.skip('Chrome or Chromium is not installed')
  const text = '= Guide\n\nIntro\n\n::: details "Menu"\nMore.\n\nEven more.\n:::\n\nAfter.\n'
  await withPages(text, async (page, name) => {
    if (name !== 'preview') return
    assert.deepEqual(await page.evaluate(() => window.sent), [{ type: 'ready' }])
    await page.addStyleTag({ content: 'main > *, section > * { min-height: 300px } main { padding-bottom: 900px }' })
    const send = (type, line) => page.evaluate((data) => window.dispatchEvent(new MessageEvent('message', { data })), { type, line })
    for (const line of [6, 8]) {
      await send('highlightLine', line)
      assert.deepEqual(await page.locator('.carve-active').evaluateAll((all) => all.map((el) => el.tagName)), ['DETAILS'])
      await send('scrollToLine', line)
      assert.equal(await page.locator('details').evaluate((el) => Math.round(el.getBoundingClientRect().top)), 0, `line ${line}`)
    }
    await page.locator('details').evaluate((el) => { el.open = true })
    await send('highlightLine', 6)
    assert.equal(await page.locator('.carve-active').innerText(), 'More.')
  })
})
