import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { commands, host, openWorkspace } from './extension-host.mjs'

const files = {
  'docs/book.crv': '[top](top.html) ![i](img/i.png) [ref][r] [web](https://example.org/)\n\n[r]: ../other.html\n\n{{ ch/one.crv }}\n',
  'docs/ch/one.crv': '[up](../) [fig](fig.png)\n',
}

test('Export to Markdown shows what the file lost', async (t) => {
  const { root } = await openWorkspace(t, { 'book.crv': '```=latex\n\\x\n```\n' }, 'book.crv')
  host.saveTarget = join(root, 'book.md')
  await commands.executeCommand('carve.exportMarkdown')
  assert.match(host.messages.at(-1).text, /^Exported book\.md; 1 part\(s\) .*raw format "latex"/)
})

for (const enabled of ['on', 'off']) {
  test(`exports saved elsewhere keep relative destinations working, includes ${enabled}`, async (t) => {
    const { root } = await openWorkspace(t, files, 'docs/book.crv')
    host.settings['carve.includes.enabled'] = enabled
    host.saveTarget = join(root, 'out', 'html', 'book.html')
    await commands.executeCommand('carve.exportHtml')
    const html = readFileSync(host.saveTarget, 'utf8')
    const targets = [...html.slice(html.indexOf('<main>'), html.indexOf('</main>')).matchAll(/(?:href|src)="([^"]*)"/g)].map((match) => match[1])
    const parent = ['../../docs/top.html', '../../docs/img/i.png', '../../other.html', 'https://example.org/']
    const child = ['../../docs/', '../../docs/ch/fig.png']
    assert.deepEqual(targets, enabled === 'on' ? [...parent, ...child] : parent)

    host.saveTarget = join(root, 'out', 'book.md')
    await commands.executeCommand('carve.exportMarkdown')
    const markdown = readFileSync(host.saveTarget, 'utf8')
    for (const target of ['../docs/top.html', '../docs/img/i.png', '../other.html']) assert.ok(markdown.includes(`(${target})`) || markdown.includes(`: ${target}`), markdown)
  })
}

test('exports saved beside the document keep destinations as written', async (t) => {
  const { root } = await openWorkspace(t, { 'book.crv': '[a](./a.html) ![b](sub/../b.png)\n' }, 'book.crv')
  host.saveTarget = join(root, 'renamed.md')
  await commands.executeCommand('carve.exportMarkdown')
  assert.equal(readFileSync(host.saveTarget, 'utf8'), '[a](./a.html) ![b](sub/../b.png)\n')
})

test('a wiki link of an export saved elsewhere names the same page', async (t) => {
  const { root } = await openWorkspace(t, { 'docs/book.crv': ':wiki[Some Page] :wiki[#Part]\n' }, 'docs/book.crv')
  host.saveTarget = join(root, 'out', 'book.html')
  await commands.executeCommand('carve.exportHtml')
  const html = readFileSync(host.saveTarget, 'utf8')
  assert.match(html, /href="\.\.\/docs\/some-page"/)
  assert.match(html, /href="#Part"/)
})

test('a wiki link of an included file resolves from the folder of that file', async (t) => {
  const { root } = await openWorkspace(t, {
    'docs/book.crv': ':wiki[Root]\n\n{{ sub/child.crv }}\n\n{{ beside.crv }}\n',
    'docs/sub/child.crv': ':wiki[Other] [l](other.crv) :wiki[Other#Part|text] :wiki[#Part] :wiki[/top]\n\n{{ deep/leaf.crv }}\n',
    'docs/sub/deep/leaf.crv': ':wiki[Leaf]\n',
    'docs/beside.crv': ':wiki[Beside]\n',
  }, 'docs/book.crv')
  const exported = async (...target) => {
    host.saveTarget = join(root, ...target)
    await commands.executeCommand('carve.exportHtml')
    return hrefs(readFileSync(host.saveTarget, 'utf8'))
  }
  const hrefs = (html) => [...html.slice(html.indexOf('<main')).matchAll(/<a href="([^"]*)"/g)].map((match) => match[1])

  const beside = ['root', 'sub/other', 'sub/other.crv', 'sub/other#Part', '#Part', '/top', 'sub/deep/leaf', 'beside']
  assert.deepEqual(await exported('docs', 'book.html'), beside)
  assert.deepEqual(await exported('out', 'book.html'),
    beside.map((href) => /^[#/]/.test(href) ? href : `../docs/${href}`))
  assert.deepEqual(await exported('docs', 'sub', 'book.html'),
    ['../root', 'other', 'other.crv', 'other#Part', '#Part', '/top', 'deep/leaf', '../beside'])
})
