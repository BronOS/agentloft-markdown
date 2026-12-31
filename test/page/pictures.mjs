// Pictures: near the file, from the web, and none; that nothing moves when they come; and that nothing asks the web.

import { expect, test } from '../../testkit/page/test.mjs'

/** 2 by 3 pixels. */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEUlEQVR4nGP4z8DwH4QZYAwAR8oH+XHQpLUAAAAASUVORK5CYII='
const svg = (more, inside = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${more}><rect width="100%" height="100%" fill="#888"/>${inside}</svg>`
const SIZED = svg('width="300" height="200"')
const shown = (doc, name) => doc.page.getByRole('img', { name, exact: true })
const picture = (doc, words) => doc.page.locator('.md-picture', { hasText: words }).first()
/** The object URLs that were made and not given back. */
const urls = () => {
  const all = globalThis.urls = new Set()
  const [make, end] = [URL.createObjectURL, URL.revokeObjectURL]
  URL.createObjectURL = (blob) => {
    const url = make.call(URL, blob)
    all.add(url)
    return url
  }
  URL.revokeObjectURL = (url) => {
    all.delete(url)
    end.call(URL, url)
  }
}
const topOf = (doc, words) => doc.page.evaluate(async (w) => {
  const v = await globalThis.stand.view()
  return v.coordsAtPos(v.state.doc.toString().indexOf(w)).top
}, words)

test('a picture is drawn in place of its source, with its words, and in the caret’s line below its source', async ({ doc, page }) => {
  const text = 'one\n\n![A small one](a%20b.png "title")\n\n- ![in a list](wide.svg)\n\na ![dot](a%20b.png) in a line\n\nlast\n'
  await doc.open(text, { pictures: { 'a b.png': PNG, 'wide.svg': svg('viewBox="0 0 400 100"') } })
  await expect(shown(doc, 'A small one')).toHaveCSS('width', '2px')
  await expect(page.locator('figcaption')).toHaveText(['A small one', 'in a list'])
  // One that says only its shape is as wide as the text.
  const { width, height } = await shown(doc, 'in a list').boundingBox()
  expect(width).toBeGreaterThan(600)
  expect(Math.abs(width / height - 4)).toBeLessThan(.1)
  await expect(page.locator('figure')).toHaveCount(2)
  // Asked for once, however often it is there.
  expect((await doc.calls('picture')).flat().toSorted()).toEqual(['a b.png', 'wide.svg'])
  await expect(page.locator('.md-mark')).toHaveCount(0)
  await shown(doc, 'A small one').click()
  expect(await doc.caret()).toBe(text.indexOf(' "title")') + 9)
  await expect(page.locator('.md-pic.md-here .md-mark')).toHaveText(['![A small one]', '(a%20b.png "title")'].map((t) => t.replace(']', '')
    .replace('(', '](')))
  await expect(shown(doc, 'A small one')).toBeVisible()
  await doc.type('!')
  expect(await doc.text()).toBe(text.replace('"title")', '"title")!'))
  // Who types its words sees the same picture all the while.
  await page.evaluate(() => { globalThis.first = document.querySelector('figure img, .md-picture img') })
  await doc.at('small one')
  await doc.type('very ')
  await expect(shown(doc, 'A very small one')).toBeVisible()
  expect(await page.evaluate(() => globalThis.first.isConnected && globalThis.first.alt)).toBe('A very small one')
  // By the arrows into it and out again, over no line.
  await doc.at('one')
  await doc.press('ArrowDown', 'ArrowDown')
  await expect(page.locator('.md-pic.md-here')).toHaveCount(0)
  await expect(page.locator('.md-here .md-mark').first()).toBeVisible()
})

test('the caret goes up and down through lines of pictures', async ({ doc }) => {
  const text = 'one\n![a](a.svg)\n![b](https://b.example/b.png)\n\n- ![c](a.svg)\nlast'
  await doc.open(text, { pictures: { 'a.svg': SIZED } })
  await expect(shown(doc, 'c')).toBeVisible()
  await doc.at('one')
  const line = () => doc.page.evaluate(async () => {
    const { state } = await globalThis.stand.view()
    return state.doc.lineAt(state.selection.main.head).number
  })
  for (let n = 1; n < 6; n++) {
    expect(await line()).toBe(n)
    await doc.press('ArrowDown')
    await doc.drawn()
  }
  for (let n = 6; n > 1; n--) {
    expect(await line()).toBe(n)
    await doc.press('ArrowUp')
    await doc.drawn()
  }
  // With Shift too, and no line is left out.
  for (const n of [2, 3, 4]) {
    await doc.press('Shift+ArrowDown')
    await doc.drawn()
    expect(await line()).toBe(n)
  }
  // Home and End are the two sides of the source.
  await doc.at('![b]')
  await doc.press('End')
  expect(await doc.caret()).toBe(text.indexOf('b.png)') + 6)
  await doc.press('Home')
  expect(await doc.caret()).toBe(text.indexOf('![b]'))
})

test('in a narrow page all fits: a wide picture is made smaller, and a long address goes on or is cut', async ({ doc, page }) => {
  await page.setViewportSize({ width: 420, height: 800 })
  const far = `https://ci.example/${'a-long-way/'.repeat(12)}b.svg`
  const path = `../${'a-long-way/'.repeat(12)}b.md`
  await doc.open(`![wide](a.svg)\n\n![Build](${far})\n\na ![small](${far}) one [link](${path})\n`, {
    pictures: { 'a.svg': svg('width="3000" height="1000"') },
  })
  const { width, height } = await shown(doc, 'wide').boundingBox()
  expect(width).toBeLessThan(400)
  expect(Math.abs(width / height - 3)).toBeLessThan(.1)
  expect(await doc.scroller.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
  // Which file it would make is all to be read.
  await expect(page.locator('.md-gone')).toHaveCount(1)
  await page.locator('.md-gone').click()
  const words = page.getByRole('menuitem', { name: `Make ${path}` }).locator('.al-lbl')
  expect(await words.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
  const box = await page.locator('.md-pop').boundingBox()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(420)
})

test('without a picture its words stand there; one that comes later is drawn', async ({ doc, page }) => {
  await doc.open('![The board](board.png)\n\n![Bad](bad.png)\n\n![](none.png)\n', {
    files: ['bad.png'], pictures: { 'bad.png': btoa('no picture') },
  })
  await expect(picture(doc, 'The board')).toHaveText('The board board.png is not there')
  await expect(picture(doc, 'Bad')).toHaveText('Bad bad.png cannot be shown here')
  await expect(page.locator('.md-picture').last()).toHaveText('Picture none.png is not there')
  // An agent has made it meanwhile, and the person comes back to the page after a while.
  await expect.poll(async () => (await doc.calls('hasFiles')).length).toBe(1)
  await page.evaluate(({ png }) => {
    globalThis.stand.there(['board.png', 'bad.png'], { 'board.png': png })
    const now = performance.now.bind(performance)
    performance.now = () => now() + 20_000
    dispatchEvent(new Event('focus'))
  }, { png: PNG })
  await expect(shown(doc, 'The board')).toBeVisible()
  await expect(picture(doc, 'Bad')).toContainText('cannot be shown here')
})

test('a picture from the web is a box, and a click on its button opens it', async ({ doc, page }) => {
  await doc.open(`![Build](https://ci.example/b.svg)

a ![small](https://ci.example/s.svg) one

[![Linked](https://ci.example/l.svg)](https://ci.example/page)

last
`)
  await doc.at('last')
  await expect(picture(doc, 'Build')).toHaveText('Build https://ci.example/b.svgOpen in the Browser')
  await page.getByRole('button', { name: 'Open in the Browser' }).click()
  await page.getByRole('button', { name: 'small' }).click()
  // The link around it is what a click on it means.
  await expect(picture(doc, 'Linked').getByRole('button')).toHaveCount(0)
  await expect(picture(doc, 'Linked')).toHaveAttribute('title', 'https://ci.example/page')
  await picture(doc, 'Linked').click()
  // The key for the link at the caret does the same.
  await doc.at('Build')
  await doc.press('Alt+Enter')
  await doc.at('Linked')
  await doc.press('Alt+Enter')
  const [build, small, linked] = ['https://ci.example/b.svg', 'https://ci.example/s.svg', 'https://ci.example/page']
  expect((await doc.calls('openLink')).map(([p]) => p)).toEqual([build, small, linked, build, linked])
  expect(await doc.calls('picture')).toEqual([])
})

test('nothing in the page asks the web, whatever the document says', async ({ doc, page, site }) => {
  const asked = []
  page.on('request', (r) => asked.push(r.url()))
  page.on('websocket', (w) => asked.push(w.url()))
  await page.route((url) => !url.href.startsWith(site) && !/^(?:blob|data):/.test(url.href), (route) => route.abort())
  const out = 'http://127.0.0.1:9/seen'
  const evil = svg('width="40" height="40" xmlns:xlink="http://www.w3.org/1999/xlink"', `<image href="${out}/1.png" width="9" height="9"/>
    <image xlink:href="${out}/2.png" width="9" height="9"/><style>@import url(${out}/3.css); rect { fill: url(${out}/4.svg#a) }</style>
    <foreignObject width="9" height="9"><img xmlns="http://www.w3.org/1999/xhtml" src="${out}/5.png"/></foreignObject>
    <script>fetch('${out}/6')</script>`)
  const text = `---
picture: ![a](${out}/a.png)
---
![web](${out}/b.png) ![web](http://127.0.0.1:9/seen/c.png)

![evil](evil.svg)

![d](//127.0.0.1:9/seen/d.png) ![e](data:image/svg+xml,<svg/onload=alert(1)>) [f](javascript:fetch('${out}/f'))

<img src="${out}/g.png"><script>fetch('${out}/h')</script><link rel=stylesheet href=${out}/i.css>

<div style="background: url(${out}/j.png)"><iframe src="${out}/k"></iframe></div>

![<img src=${out}/l.png onerror=alert(1)>](m.png) [${out}](n.md) ${out}/o <${out}/p>

> [!<img src=${out}/q.png>] <img src=${out}/r.png>

## <img src=${out}/s.png>

[id]: ${out}/t.png
![u][id]
`
  await doc.open(text, { pictures: { 'evil.svg': evil } })
  await expect(shown(doc, 'evil')).toBeVisible()
  await page.getByRole('button', { name: 'Outline' }).click()
  for (const l of await page.locator('.md-link').all()) await l.hover({ force: true })
  await page.evaluate(() => globalThis.stand.everywhere())
  await page.waitForTimeout(300)
  expect(asked.filter((u) => !u.startsWith(`${site}/`) && !u.startsWith('blob:'))).toEqual([])
  // What the document says is on the page as text, and as nothing else.
  expect(await page.locator('#page').evaluate((e) => e.querySelectorAll('script, iframe, link, object, embed, a[href]').length)).toBe(0)
  const images = page.locator('#page img:not(.cm-widgetBuffer)')
  expect(await images.evaluateAll((all) => all.filter((i) => !i.src.startsWith('blob:')).length)).toBe(0)
})

const LONG = `# Top

![first](a.svg)

${Array.from({ length: 30 }, (_, i) => `Line ${i} above.\n`).join('\n')}
![second](a.svg)

${Array.from({ length: 60 }, (_, i) => `Line ${i} below.\n`).join('\n')}`

test('a picture that arrives leaves what one looks at in its place', async ({ doc, page }) => {
  const pictures = { 'a.svg': SIZED }
  const arrive = async () => {
    await expect.poll(() => page.evaluate(() => globalThis.stand.give())).toBeGreaterThan(0)
    await expect(page.locator('img.md-image').first()).toBeAttached()
    await doc.drawn()
  }
  // Both are above the first line on the screen.
  await doc.open(LONG, { pictures, slow: true })
  await page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const { EditorView } = (await import('/sdk/1/editor.js')).view
    v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.toString().indexOf('Line 1 below'), { y: 'start' }) })
  })
  await doc.drawn()
  let was = await topOf(doc, 'Line 3 below')
  await arrive()
  expect(Math.abs(await topOf(doc, 'Line 3 below') - was)).toBeLessThanOrEqual(1)
  // On the screen, and somebody types below it.
  await doc.open(LONG, { pictures, slow: true })
  await doc.at('Line 4 above')
  await doc.drawn()
  was = await topOf(doc, 'Line 4 above')
  await arrive()
  expect(Math.abs(await topOf(doc, 'Line 4 above') - was)).toBeLessThanOrEqual(1)
  expect(await doc.caret()).toBe(LONG.indexOf('Line 4 above'))
  // Nobody types: the top of the page stays, and at the very top one stays there.
  await doc.open(LONG, { pictures, slow: true })
  was = await topOf(doc, 'Top')
  await arrive()
  expect(await topOf(doc, 'Top')).toBe(was)
  expect(await doc.scroller.evaluate((e) => e.scrollTop)).toBe(0)
})

test('pictures keep their height while one scrolls, and their memory is given back', async ({ doc, page }) => {
  await page.addInitScript(urls)
  const count = 60
  const pictures = Object.fromEntries(Array.from({ length: count }, (_, i) => [`${i}.svg`, svg(`width="300" height="${200 + i}"`)]))
  await doc.open(`# Top\n\n${Array.from({ length: count }, (_, i) => `![p${i}](${i}.svg)\n\nAfter ${i}\n`).join('\n')}`, { pictures })
  const end = () => doc.scroller.evaluate((e) => { e.scrollTop = e.scrollHeight })
  const height = () => doc.scroller.evaluate((e) => e.scrollHeight)
  const kept = () => page.evaluate(() => globalThis.urls.size)
  for (let y = 0; y < count * 280; y += 600) {
    await doc.scroller.evaluate((e, to) => { e.scrollTop = to }, y)
    await doc.drawn()
    await page.waitForTimeout(15)
  }
  await end()
  await expect(shown(doc, `p${count - 1}`)).toBeVisible()
  await doc.drawn()
  expect(await page.evaluate(() => globalThis.stand.calls.filter((c) => c.call === 'picture').length)).toBeGreaterThanOrEqual(count - 5)
  // Those on the screen and around it, and the last dozen.
  expect(await kept()).toBeLessThan(30)
  // Back up: each is as high as it was before its bytes are there again, so nothing moves.
  await page.evaluate(() => globalThis.stand.hold())
  await doc.scroller.evaluate((e) => { e.scrollTop = 600 })
  await doc.drawn()
  await doc.drawn()
  const [was, all] = [await topOf(doc, 'After 3\n'), await height()]
  await expect(page.locator('span.md-image').first()).toBeAttached()
  await expect.poll(() => page.evaluate(() => globalThis.stand.give())).toBeGreaterThan(0)
  await expect(shown(doc, 'p3')).toBeVisible()
  await expect.poll(async () => {
    await page.evaluate(() => globalThis.stand.give())
    return page.locator('span.md-image').count()
  }).toBe(0)
  await doc.drawn()
  expect(await topOf(doc, 'After 3\n')).toBe(was)
  expect(await height()).toBe(all)
  expect(await kept()).toBeLessThan(30)
})

test('a path that is typed is asked for when one stops, and not letter by letter', async ({ doc }) => {
  await doc.open('![a](b)\n\nlast\n', { pictures: { 'bcdefgh.svg': SIZED } })
  await doc.at('b)', { after: false })
  await doc.press('ArrowRight')
  await expect.poll(() => doc.calls('picture')).toEqual([['b']])
  await doc.type('cdefgh.svg')
  await expect(shown(doc, 'a')).toBeVisible()
  expect(await doc.calls('picture')).toEqual([['b'], ['bcdefgh.svg']])
  // Also by a slow hand: no letter's own time runs out while the next ones are typed.
  await doc.open('![a](b)\n\nlast\n', { pictures: { 'bcdefgh.svg': SIZED } })
  await doc.at('b)', { after: false })
  await doc.press('ArrowRight')
  await expect.poll(() => doc.calls('picture')).toEqual([['b']])
  await doc.page.keyboard.type('cdefgh.svg', { delay: 150 })
  await expect(shown(doc, 'a')).toBeVisible()
  expect(await doc.calls('picture')).toEqual([['b'], ['bcdefgh.svg']])
})

test('a picture that is made later is drawn, also when it was known before that it is not there', async ({ doc, page }) => {
  await doc.open(`[board](board.png)\n\n${'line\n\n'.repeat(80)}![The board](board.png)\n`)
  await expect(page.locator('.md-gone')).toHaveCount(1)
  await doc.scroller.evaluate((e) => { e.scrollTop = e.scrollHeight })
  await expect(picture(doc, 'The board')).toHaveText('The board board.png is not there')
  await page.evaluate(({ png }) => {
    globalThis.stand.there(['board.png'], { 'board.png': png })
    const now = performance.now.bind(performance)
    performance.now = () => now() + 20_000
    dispatchEvent(new Event('focus'))
  }, { png: PNG })
  await expect(shown(doc, 'The board')).toBeVisible()
})

test('a picture that was half written is asked for again, and one that stays so not for ever', async ({ doc, page }) => {
  // What waits for 15 seconds waits for a moment.
  await page.addInitScript(() => {
    const wait = globalThis.setTimeout
    globalThis.setTimeout = (what, ms, ...more) => wait(what, ms === 15_000 ? 150 : ms, ...more)
  })
  await doc.open('![Half](half.png)\n\n![Bad](bad.png)\n', {
    files: ['half.png', 'bad.png'], pictures: { 'half.png': PNG.slice(0, 40), 'bad.png': btoa('no picture') },
  })
  await expect(picture(doc, 'Half')).toHaveText('Half half.png cannot be shown here')
  await page.evaluate((png) => globalThis.stand.there(['half.png', 'bad.png'], { 'half.png': png }), PNG)
  await expect(shown(doc, 'Half')).toBeVisible()
  const bad = async () => (await doc.calls('picture')).filter(([p]) => p === 'bad.png').length
  await expect.poll(bad).toBe(4)
  await page.waitForTimeout(500)
  expect(await bad()).toBe(4)
  await expect(picture(doc, 'Bad')).toHaveText('Bad bad.png cannot be shown here')
})

test('of a double click on a picture the first is the one', async ({ doc, page }) => {
  await doc.open(`![Build](https://ci.example/b.svg)

a ![small](https://ci.example/s.svg) one

[![Linked](a.svg)](https://ci.example/page)
`, { pictures: { 'a.svg': SIZED } })
  await page.getByRole('button', { name: 'Open in the Browser' }).dblclick()
  await page.getByRole('button', { name: 'small' }).dblclick()
  await shown(doc, 'Linked').dblclick()
  expect((await doc.calls('openLink')).map(([p]) => p)).toEqual(
    ['b.svg', 's.svg', 'page'].map((p) => `https://ci.example/${p}`),
  )
})

test('an SVG that never ends its first tag costs no time', async ({ doc, page }) => {
  await doc.open('text\n')
  const ms = await page.evaluate(async () => {
    const { isShape } = await import('/v/page/view/pictures.js')
    const of = (text) => isShape(new Blob([text], { type: 'image/svg+xml' }))
    const read = [await of('<?xml version="1.0"?><svg viewBox="0 0 4 1">'), await of('<svg viewBox="0 0 4 1" width="4">')]
    if (read.join() !== 'true,false') throw new Error('not read')
    const from = performance.now()
    for (let i = 0; i < 5; i++) await of('<svg '.repeat(20_000))
    return performance.now() - from
  })
  expect(ms).toBeLessThan(300)
})
