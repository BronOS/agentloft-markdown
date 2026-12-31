// Links: a click, a press that is none, the keys, and links to no file. The table of what an address means is `test/links.test.mjs`.

import { expect, test } from '../../testkit/page/test.mjs'

const TEXT = `# One

Before [file](docs/a%20b.md#L7) and [none](no.md), some **bold** words.

[web](https://example.com/x) [mail](mailto:me@example.com?subject=no) [here](#the-last-part) [nowhere](#nowhere) [folder](docs/)

[by id][far] and [![pic](p.png)](docs/a%20b.md) https://bare.example

${'line\n\n'.repeat(60)}
## The last part

last

[far]: no.md
`
const given = { files: ['docs/a b.md'] }
const link = (doc, words) => doc.page.locator('.md-link', { hasText: words }).first()
const opened = async (doc) =>
  (await doc.calls('openLink')).map(([path, o]) => `${path}${o.line ? `:${o.line}` : ''}${o.split ? ' split' : ''}`)
const menu = (doc) => doc.page.getByRole('menu', { name: 'This file is not there' })
/** The middle of a link. */
const middle = async (doc, words) => {
  const { x, y, width, height } = await link(doc, words).boundingBox()
  return { x: x + width / 2, y: y + height / 2 }
}
const open = async (doc, more = {}) => {
  await doc.open(TEXT, { ...given, ...more })
  await expect(link(doc, 'none')).toHaveClass(/md-gone/)
}

test('a click opens a link once, and the caret stays where it was', async ({ doc }) => {
  await open(doc)
  await doc.at('Before')
  await link(doc, 'file').click()
  expect(await opened(doc)).toEqual(['docs/a b.md:7'])
  expect(await doc.caret()).toBe(TEXT.indexOf('Before'))
  await link(doc, 'web').click()
  await link(doc, 'bare').click()
  await link(doc, 'file').click({ modifiers: ['ControlOrMeta'] })
  expect((await opened(doc)).slice(1)).toEqual(['https://example.com/x', 'https://bare.example/', 'docs/a b.md:7 split'])
  await link(doc, 'mail').click()
  expect(await doc.calls('openUrl')).toEqual([['mailto:me@example.com']])
  // Of a double click the first is the one.
  await link(doc, 'web').dblclick()
  expect(await opened(doc)).toHaveLength(5)
  // Where a click goes is told before it.
  await expect(link(doc, 'web')).toHaveAttribute('title', 'https://example.com/x')
  expect(await doc.edited()).toBe(null)
})

test('a click opens a link also when marks come beside it with the press', async ({ doc, page }) => {
  await doc.open('some **bold** words and [file](a.md) more\n', { files: ['a.md'] })
  await doc.at('bold')
  await page.getByRole('button', { name: 'Outline' }).focus()
  await expect(page.locator('.md-mark')).toHaveCount(0)
  await link(doc, 'file').click()
  expect(await opened(doc)).toEqual(['a.md'])
  await expect(page.locator('.md-mark')).toHaveCount(2)
})

test('a press that ends elsewhere, that selects, or that is no plain click opens nothing', async ({ doc, page }) => {
  await open(doc)
  await doc.at('Before')
  const [file, bold] = [await middle(doc, 'file'), await page.locator('.md-bold').first().boundingBox()]
  // From the link to a word beside it: selected, as from any other word.
  await page.mouse.move(file.x, file.y)
  await page.mouse.down()
  await page.mouse.move(bold.x + 10, bold.y + 5, { steps: 5 })
  await page.mouse.up()
  const [from, to] = await doc.caret()
  expect(TEXT.slice(from, to)).toMatch(/^i?l?e?\]\(docs.*\*\*b?o?$/)
  // Out of the link and back again.
  await doc.at('Before')
  await page.mouse.move(file.x, file.y)
  await page.mouse.down()
  await page.mouse.move(file.x, file.y + 60, { steps: 4 })
  await page.mouse.move(file.x, file.y, { steps: 4 })
  await page.mouse.up()
  // Among the words of the link.
  await doc.at('Before')
  await page.mouse.move(file.x - 10, file.y)
  await page.mouse.down()
  await page.mouse.move(file.x + 8, file.y, { steps: 4 })
  await page.mouse.up()
  // From beside it into it.
  await doc.at('Before')
  await page.mouse.move(bold.x + 10, bold.y + 5)
  await page.mouse.down()
  await page.mouse.move(file.x, file.y, { steps: 5 })
  await page.mouse.up()
  await doc.at('Before')
  await link(doc, 'file').click({ button: 'right' })
  await link(doc, 'file').click({ modifiers: ['Shift'] })
  await doc.at('Before')
  await link(doc, 'file').click({ button: 'middle' })
  expect(await opened(doc)).toEqual([])
})

test('a link with the caret in it is typed in, and the caret gets there by the arrows and beside it', async ({ doc }) => {
  await open(doc)
  await doc.at('Before', { after: true })
  await doc.press('ArrowRight', 'ArrowRight', 'ArrowRight')
  await expect(link(doc, 'file')).toHaveClass(/md-on/)
  await link(doc, 'file').click()
  expect(await opened(doc)).toEqual([])
  const at = TEXT.indexOf('file')
  expect(await doc.caret()).toBeGreaterThanOrEqual(at)
  expect(await doc.caret()).toBeLessThanOrEqual(at + 4)
  await link(doc, 'file').click({ modifiers: ['ControlOrMeta'] })
  expect(await opened(doc)).toEqual(['docs/a b.md:7 split'])
  await doc.press('Alt+Enter')
  await doc.press('Mod+Alt+Enter')
  expect((await opened(doc)).slice(1)).toEqual(['docs/a b.md:7', 'docs/a b.md:7 split'])
  // Beside no link the key is what it was.
  await doc.at('bold')
  await doc.press('Alt+Enter')
  expect(await opened(doc)).toHaveLength(3)
})

test('in Reading a click opens too, and Tab goes from link to link', async ({ doc, page }) => {
  await open(doc)
  await doc.mode('Reading')
  await link(doc, 'web').click()
  expect(await opened(doc)).toEqual(['https://example.com/x'])
  await link(doc, 'file').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ControlOrMeta+Enter')
  expect((await opened(doc)).slice(1)).toEqual(['docs/a b.md:7', 'docs/a b.md:7 split'])
  await expect(page.getByRole('link', { name: 'file' })).toHaveCount(1)
  // A picture that is a link is one stop.
  await page.locator('.md-goes').focus()
  await page.keyboard.press('Enter')
  expect((await opened(doc)).at(-1)).toBe('docs/a b.md')
  await link(doc, 'none').click()
  await expect(menu(doc).getByRole('menuitem')).toHaveText(['Make no.md'])
})

test('#heading goes to it, also in a folded part; without one it is said', async ({ doc, page }) => {
  await open(doc)
  await doc.at('last\n')
  await page.locator('.md-heading', { hasText: 'The last part' }).getByRole('button', { name: 'Fold this part' }).click()
  await doc.scrollTo(0)
  await link(doc, 'here').click()
  await doc.drawn()
  expect(await doc.caret()).toBe(TEXT.indexOf('The last part'))
  await expect(page.locator('.md-heading', { hasText: 'The last part' })).toBeInViewport()
  await expect(doc.body).toBeFocused()
  await doc.scrollTo(0)
  await link(doc, 'nowhere').click()
  const said = page.locator('.md-pop')
  await expect(said).toContainText('There is no such heading here')
  await said.getByRole('menuitem', { name: 'Change the link' }).click()
  expect(await doc.caret()).toBe(TEXT.indexOf('#nowhere') + 8)
  await expect(said).toHaveCount(0)
  expect(await opened(doc)).toEqual([])
})

test('a link to no file looks different, and a click offers to make it or to change the link', async ({ doc, page }) => {
  await open(doc)
  await expect(link(doc, 'by id')).toHaveClass(/md-gone/)
  await expect(link(doc, 'folder')).toHaveClass(/md-gone/)
  await expect(link(doc, 'file')).not.toHaveClass(/md-gone/)
  await expect(link(doc, 'none')).toHaveAttribute('title', 'no.md is not there. Click to make it')
  await doc.at('Before')
  await link(doc, 'none').click()
  await expect(menu(doc).getByRole('menuitem')).toHaveText(['Make no.md', 'Change the link'])
  await expect(menu(doc).getByRole('menuitem').first()).toBeFocused()
  expect(await opened(doc)).toEqual([])
  const [word, box] = [await link(doc, 'none').boundingBox(), await menu(doc).boundingBox()]
  expect(Math.abs(box.x - word.x)).toBeLessThanOrEqual(1)
  expect(box.y).toBeGreaterThanOrEqual(word.y + word.height)
  expect(box.y).toBeLessThan(word.y + word.height + 12)
  // Esc closes it, and the keys go back to the text.
  await page.keyboard.press('Escape')
  await expect(menu(doc)).toHaveCount(0)
  await expect(doc.body).toBeFocused()
  // Made: agentloft makes it, and the link is one like any other.
  await link(doc, 'none').click()
  await page.evaluate(() => globalThis.stand.there(['docs/a b.md', 'no.md']))
  await page.keyboard.press('Enter')
  expect(await opened(doc)).toEqual(['no.md'])
  await expect(link(doc, 'none')).not.toHaveClass(/md-gone/)
  // A folder has nothing to make.
  await link(doc, 'folder').click()
  await expect(page.locator('.md-pop')).toContainText('This is a folder, and does not open here')
  await expect(page.locator('.md-pop').getByRole('menuitem')).toHaveText(['Change the link'])
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  expect(await doc.caret()).toBe(TEXT.indexOf('(docs/)') + 6)
})

test('a link that is the first thing opens by a click, each time, until the caret is placed there', async ({ doc, page }) => {
  await doc.open('[Back](b.md)\n\ntext\n', { files: ['b.md'] })
  await link(doc, 'Back').click()
  await link(doc, 'Back').click()
  expect(await opened(doc)).toEqual(['b.md', 'b.md'])
  await expect(page.locator('.md-on')).toHaveCount(0)
  await doc.press('ArrowRight')
  await link(doc, 'Back').click()
  expect(await opened(doc)).toHaveLength(2)
})

test('a file that is not made since its folder is missing: that is said', async ({ doc, page }) => {
  await doc.open('x [deep](sub/none.md) [near](near.md) [up](../up.md) [there](docs/new.md) [is](docs/is.md)\n', { files: ['docs/is.md'] })
  await doc.at('x')
  await expect(link(doc, 'deep')).toHaveClass(/md-gone/)
  await link(doc, 'deep').click()
  await menu(doc).getByRole('menuitem', { name: 'Make sub/none.md' }).click()
  await expect(page.getByRole('status')).toHaveText('Not made: there is no folder “sub” here')
  for (const words of ['near', 'up', 'there']) {
    await link(doc, words).click()
    await menu(doc).getByRole('menuitem', { name: /^Make/ }).click()
    await doc.drawn()
    await expect(page.locator('.md-pop')).toHaveCount(0)
  }
})

test('the link by an id is changed where its address stands', async ({ doc, page }) => {
  await open(doc)
  await link(doc, 'by id').click()
  await page.getByRole('menuitem', { name: 'Change the link' }).click()
  expect(await doc.caret()).toBe(TEXT.lastIndexOf('no.md') + 5)
  await doc.type('x')
  expect(await doc.text()).toBe(TEXT.replace('[far]: no.md', '[far]: no.mdx'))
})

test('the link that is changed is the one that was clicked, also when the file changed meanwhile; one that is gone is not', async ({ doc, page }) => {
  const text = 'One [a](no.md) and [b](no.md)\n\nand [c][id]\n\n[id]: none.md\n'
  const change = async (name, disk) => {
    await doc.open(text)
    await doc.at('One')
    await expect(link(doc, name)).toHaveClass(/md-gone/)
    await link(doc, name).click()
    await doc.disk(disk)
    await page.getByRole('menuitem', { name: 'Change the link' }).click()
    await expect(doc.body).toBeFocused()
    return doc.caret()
  }
  const above = `# New\n\n${text}`
  expect(await change('b', above)).toBe(above.indexOf('no.md) and [b]') + 'no.md) and [b](no.md'.length)
  expect(await change('c', above)).toBe(above.indexOf('none.md') + 7)
  for (const [name, disk] of [['a', text.replace('[a](no.md) and ', '')], ['a', text.replace('(no.md)', '')], ['c', text.replace('[id]: none.md\n', '')]]) {
    expect(await change(name, disk), disk).toBe(0)
  }
})

test('a file that is gone when one clicks looks so from then on; a no and too many questions say nothing', async ({ doc, page }) => {
  await open(doc)
  await page.evaluate(() => globalThis.stand.there([]))
  await link(doc, 'file').click()
  await expect(link(doc, 'file')).toHaveClass(/md-gone/)
  await expect(page.locator('.md-pop')).toHaveCount(0)
  for (const code of ['cancelled', 'limited']) {
    await doc.open(TEXT, { ...given, refuses: { openLink: code } })
    await link(doc, 'web').click()
    await doc.drawn()
    await expect(page.locator('.md-pop')).toHaveCount(0)
  }
  await doc.open(TEXT, { ...given, refuses: { openLink: 'unavailable' } })
  await link(doc, 'web').click()
  await expect(page.getByRole('status')).toHaveText('This link could not be opened')
})

test('nothing of a read-only file is offered to be changed', async ({ doc, page }) => {
  await open(doc, { readOnly: true })
  await link(doc, 'none').click()
  await expect(menu(doc).getByRole('menuitem')).toHaveText(['Make no.md'])
  await page.keyboard.press('Escape')
  await link(doc, 'nowhere').click()
  await expect(page.locator('.md-pop')).toHaveText('There is no such heading here')
})

test('agentloft is asked for all files on the screen together, and not for each letter', async ({ doc, page }) => {
  const many = Array.from({ length: 450 }, (_, i) => `[${i}](f${i}.md)`)
  await doc.open(`${many.join(' ')}\n\nlast [x](y`, { files: ['f3.md', 'f440.md'] })
  await expect(link(doc, '440')).toHaveCount(1)
  await expect.poll(async () => (await doc.calls('hasFiles')).map(([p]) => p.length)).toEqual([200, 200, 50])
  await expect(link(doc, '449')).toHaveClass(/md-gone/)
  await expect(page.locator('.md-link:not(.md-gone)')).toHaveText(['3', '440'])
  // Each letter of this one makes another path.
  await doc.at('(y', { after: true })
  await doc.type(')')
  await doc.press('ArrowLeft')
  const start = Date.now()
  for (const c of 'abcdefghijklmnopqrst') {
    await doc.type(c)
    await page.waitForTimeout(50)
  }
  await expect.poll(async () => (await doc.calls('hasFiles')).at(-1)[0]).toEqual(['yabcdefghijklmnopqrst'])
  const asked = (await doc.calls('hasFiles')).length - 3
  expect(asked).toBeLessThanOrEqual(Math.ceil((Date.now() - start) / 600) + 1)
})

test('the outline and a link to it agree on a heading with a link in it', async ({ doc }) => {
  const text = 'and [go](#see-the-plan-now)\n\n## See [the *plan*](plan.md) `now`\n'
  await doc.open(text, { files: ['plan.md'] })
  await link(doc, 'go').click()
  expect(await doc.caret()).toBe(text.indexOf('See'))
})

test('a menu that is gone listens for Esc no longer', async ({ doc, page }) => {
  await doc.open('A [gone](gone.md) and [none](none.md)')
  const before = await page.evaluate(() => globalThis.stand.listen('escape'))
  for (let n = 0; n < 6; n++) {
    // The second click takes the place of the first one's menu.
    await doc.body.getByText(n % 2 ? 'gone' : 'none', { exact: true }).click()
    await expect(page.locator('.md-pop')).toHaveCount(1)
  }
  expect(await page.evaluate(() => globalThis.stand.listen('escape'))).toBeLessThanOrEqual(before + 1)
  await doc.press('Escape')
  await expect(page.locator('.md-pop')).toHaveCount(0)
  expect(await page.evaluate(() => globalThis.stand.listen('escape'))).toBeLessThanOrEqual(before)
})
