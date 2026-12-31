// What helps who writes: the menu of `/`, a header that becomes a table, lists, and the looks of what is selected, by their keys, by a mark
// that is typed and by the bar. In the text and in the cells of a table.

import { expect, test } from '../../testkit/page/test.mjs'

const TABLE = '| a | b |\n|---|---|\n| one two | d |\n'

const menu = (doc) => doc.page.getByRole('listbox', { name: 'Add' })
const chosen = (doc) => menu(doc).getByRole('option', { selected: true }).locator('.name')
const bar = (doc) => doc.page.getByRole('toolbar', { name: 'Format the selected text' })
const button = (doc, name) => bar(doc).getByRole('button', { name })
const cell = (doc, r, c) => doc.page.locator('.md-table').first().locator('tr').nth(r).locator('th, td').nth(c)
const is = (doc, text) => expect.poll(doc.text).toBe(text)
/** Double-clicks a word of a cell or of the text: it is selected. */
const word = async (doc, at, words) => {
  const box = await at.evaluate((el, what) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let t = walk.nextNode(); t !== null; t = walk.nextNode()) {
      const from = t.nodeValue.indexOf(what)
      if (from < 0) continue
      const range = document.createRange()
      range.setStart(t, from)
      range.setEnd(t, from + what.length)
      const { left, top, width, height } = range.getBoundingClientRect()
      return { x: left + width / 2, y: top + height / 2 }
    }
    throw new Error(`“${what}” is not there`)
  }, words)
  await doc.page.mouse.dblclick(box.x, box.y)
  await doc.drawn()
}

// ── The menu ──

test('`/` on an empty line opens the menu, typing finds, and Enter picks in one step of undo', async ({ doc }) => {
  await doc.open('Words\n\n')
  await doc.press('Mod+End')
  await doc.type('/')
  await expect(menu(doc).getByRole('option')).toHaveCount(13)
  await expect(chosen(doc)).toHaveText('Properties')
  await expect(doc.body).toHaveAttribute('aria-activedescendant', 'md-add-0')
  await doc.type('head')
  await expect(menu(doc).getByRole('option')).toHaveCount(3)
  await doc.press('ArrowDown')
  await expect(chosen(doc)).toHaveText('Heading 2')
  await expect(doc.body).toHaveAttribute('aria-activedescendant', 'md-add-1')
  await doc.press('Enter')
  await expect(menu(doc)).toBeHidden()
  await expect(doc.body).not.toHaveAttribute('aria-activedescendant')
  await doc.type('Next')
  await is(doc, 'Words\n\n## Next')
  await doc.press('Mod+z', 'Mod+z')
  await is(doc, 'Words\n\n/head')
  await expect(menu(doc)).toBeHidden()
})

test('a table from the menu: one types in its first cell', async ({ doc }) => {
  await doc.open('Words\n')
  await doc.at('Words', { after: true })
  await doc.press('ArrowDown')
  await doc.type('/tab')
  await doc.press('Tab')
  await doc.type('Name')
  await doc.press('Tab')
  await doc.type('Work')
  await is(doc, 'Words\n\n| Name | Work |\n|---|---|\n|  |  |')
})

test('Escape leaves the `/`, and the menu stays away from what is typed on', async ({ doc }) => {
  await doc.open('\n')
  await doc.at('')
  await doc.type('/')
  await expect(menu(doc)).toBeVisible()
  await doc.press('Escape')
  await expect(menu(doc)).toBeHidden()
  await doc.type('li')
  await expect(menu(doc)).toBeHidden()
  await doc.press('Enter')
  await is(doc, '/li\n\n')
})

test('no key is taken from who only writes a `/`', async ({ doc }) => {
  for (const words of ['/usr/local/bin', '/2026', '/ or', '//', '/zzz']) {
    await doc.open('\n')
    await doc.at('')
    await doc.type(words)
    await doc.press('Enter')
    await doc.type('x')
    await is(doc, `${words}\nx\n`)
    await expect(menu(doc)).toBeHidden()
  }
  // Within words, in code, in a cell and in the properties it is a sign like any other.
  for (const [text, at] of [['Words', 'Words'], ['```\n\n```', '```\n'], [TABLE, null], ['---\na: x\n---\n', 'a: x']]) {
    await doc.open(text)
    if (at === null) await cell(doc, 1, 1).click()
    else await doc.at(at, { after: true })
    await doc.type('/')
    await doc.drawn()
    await expect(menu(doc)).toBeHidden()
  }
})

test('the menu by the mouse, below its line and above it where there is no room', async ({ doc, page }) => {
  await doc.open('Line\n\n'.repeat(40))
  await doc.at('')
  await doc.press('ArrowDown')
  await doc.type('/')
  await doc.drawn()
  const line = await doc.body.locator('.cm-activeLine').boundingBox()
  expect((await menu(doc).boundingBox()).y).toBeGreaterThan(line.y + 10)
  const item = menu(doc).getByRole('option', { name: 'Quote' })
  await item.hover()
  await expect(chosen(doc)).toHaveText('Quote')
  await item.click()
  await doc.type('said')
  await expect.poll(async () => (await doc.text()).startsWith('Line\n> said\n\nLine')).toBe(true)
  await page.setViewportSize({ width: 700, height: 480 })
  await doc.press('Mod+End')
  await doc.type('/')
  await doc.drawn()
  const beside = async (high) => {
    const [box, last] = [await menu(doc).boundingBox(), await doc.body.locator('.cm-activeLine').boundingBox()]
    expect(box.y).toBeGreaterThanOrEqual(8)
    expect(box.y + box.height).toBeLessThanOrEqual(high - 8)
    // The line itself is seen, whatever room there is.
    expect(box.y + box.height <= last.y + 6 || box.y >= last.y + 18, JSON.stringify({ box, last })).toBe(true)
  }
  await beside(480)
  // When its line is scrolled away it goes too, and takes no keys.
  await doc.scrollTo(0)
  await expect(menu(doc)).toBeHidden()
  await page.setViewportSize({ width: 700, height: 300 })
  await doc.press('Backspace')
  await doc.type('/')
  await doc.drawn()
  await beside(300)
  await doc.press('ArrowUp')
  await expect(chosen(doc)).toHaveText('Rule')
  await expect(chosen(doc)).toBeInViewport()
})

test('the menu goes away with the keys, and Reading and Source have none', async ({ doc }) => {
  await doc.open('\n')
  await doc.at('')
  await doc.type('/')
  await expect(menu(doc)).toBeVisible()
  await doc.press('Mod+f')
  await expect(menu(doc)).toBeHidden()
  await doc.press('Escape', 'Backspace')
  // The switch goes back up as the find bar goes.
  await doc.drawn()
  await doc.mode('Source')
  await doc.press('Mod+a')
  await doc.type('/')
  await doc.drawn()
  await expect(menu(doc)).toHaveCount(0)
})

// ── Enter, Tab ──

test('a header and Enter make a table, in one step of undo', async ({ doc }) => {
  await doc.open('\n')
  await doc.at('')
  await doc.type('| Name | Work |')
  await doc.press('Enter')
  await doc.type('Alpha')
  await is(doc, '| Name | Work |\n|---|---|\n| Alpha |  |\n')
  await doc.press('Mod+z', 'Mod+z')
  await is(doc, '| Name | Work |\n')
  // Pipes among words are none.
  await doc.open('a | b\n')
  await doc.at('b', { after: true })
  await doc.press('Enter')
  await is(doc, 'a | b\n\n')
})

test('the line of dashes that one writes by habit below a new header is taken for the one that is there', async ({ doc }) => {
  const made = '| Name | Work |\n|---|---|\n|  |  |\n'
  for (const dashes of ['---|---', '|---|---|', '| --- | --- |']) {
    await doc.open('\n')
    await doc.at('')
    await doc.type('| Name | Work |')
    await doc.press('Enter')
    await doc.type(dashes)
    await doc.press('Enter')
    await is(doc, made)
    await doc.type('Alpha')
    await is(doc, made.replace('|  |  |', '| Alpha |  |'))
  }
  // Who was elsewhere meanwhile means what they write.
  await doc.open('\n')
  await doc.at('')
  await doc.type('| Name | Work |')
  await doc.press('Enter', 'Tab', 'Shift+Tab')
  await doc.type('---|---')
  await doc.press('Enter')
  expect(await doc.text()).toContain('---\\|---')
})

test('Enter on an empty line of a quote or a callout ends it, in one step of undo', async ({ doc }) => {
  for (const quote of ['> said', '> [!NOTE] Said\n> more']) {
    await doc.open(`${quote}\n`)
    await doc.at(quote.split(/\s/).at(-1), { after: true })
    await doc.press('Enter', 'Enter')
    await doc.type('out')
    await is(doc, `${quote}\n\nout\n`)
    await doc.press('Mod+z', 'Mod+z')
    await is(doc, `${quote}\n> \n`)
  }
})

test('Backspace before the words of a heading takes its whole mark, in one step of undo', async ({ doc }) => {
  await doc.open('x\n\n### Head\n')
  await doc.at('Head')
  await doc.press('Backspace')
  await is(doc, 'x\n\nHead\n')
  await doc.press('Mod+z')
  await is(doc, 'x\n\n### Head\n')
})

test('a click below the text begins a new line, and a drag or a click in a text that is only read does not', async ({ doc, page }) => {
  const below = async () => {
    const box = await doc.body.boundingBox()
    return [box.x + 200, box.y + 400]
  }
  for (const [text, then] of [
    ['# Only\nlast', '# Only\nlast\nZ'], ['- item', '- item\n\nZ'], ['> said', '> said\n\nZ'], ['```js\nx\n```', '```js\nx\n```\nZ'],
    ['last\n', 'last\nZ'], ['# Head', '# Head\nZ'],
  ]) {
    await doc.open(text)
    await page.mouse.click(...await below())
    await doc.type('Z')
    await is(doc, then)
  }
  await doc.press('Mod+z', 'Mod+z')
  await is(doc, '# Head')
  await doc.open('last')
  const [x, y] = await below()
  // There and back.
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y - 60, { steps: 4 })
  await page.mouse.move(x, y, { steps: 4 })
  await page.mouse.up()
  await page.mouse.click(x, y, { button: 'right' })
  await page.keyboard.press('Escape')
  await page.mouse.move(x, y)
  await page.keyboard.down('Shift')
  await page.mouse.click(x, y)
  await page.keyboard.up('Shift')
  await is(doc, 'last')
  await doc.mode('Reading')
  await page.mouse.click(x, y)
  await doc.open('last', { readOnly: true })
  await page.mouse.click(x, y)
  await is(doc, 'last')
})

test('lists: Enter goes on, Enter on an empty item ends it, Tab goes in and out', async ({ doc }) => {
  await doc.open('\n')
  await doc.at('')
  await doc.type('1. one')
  await doc.press('Enter')
  await doc.type('two')
  await doc.press('Tab')
  await is(doc, '1. one\n   1. two\n')
  await doc.press('Mod+z')
  await is(doc, '1. one\n2. two\n')
  await doc.press('Mod+Shift+z', 'Shift+Tab')
  await is(doc, '1. one\n2. two\n')
  await doc.press('Enter', 'Enter')
  await doc.type('Words')
  await is(doc, '1. one\n2. two\n\nWords\n')
  // Also at the second item.
  await doc.open('- one\n')
  await doc.at('one', { after: true })
  await doc.press('Enter', 'Enter')
  await doc.type('x')
  await is(doc, '- one\n\nx\n')
  await doc.open('- [ ] one\n')
  await doc.at('one', { after: true })
  await doc.press('Enter')
  await doc.type('two')
  await is(doc, '- [ ] one\n- [ ] two\n')
})

test('`- ` in an empty numbered item makes a bullet below the one before it, and an undo gives back what was typed', async ({ doc }) => {
  for (const sign of ['-', '*', '+']) {
    await doc.open('')
    await doc.at('')
    await doc.type('1. one')
    await doc.press('Enter')
    await doc.type(`${sign} `)
    await is(doc, `1. one\n   ${sign} `)
    await doc.press('Mod+z')
    await is(doc, `1. one\n2. ${sign} `)
    expect(await doc.caret()).toBe(12)
    await doc.press('Mod+Shift+z')
    await doc.type('a')
    await doc.press('Enter')
    await doc.type('b')
    // Out again, with the next number.
    await doc.press('Enter', 'Enter')
    await is(doc, `1. one\n   ${sign} a\n   ${sign} b\n2. `)
    await doc.type('two')
    await is(doc, `1. one\n   ${sign} a\n   ${sign} b\n2. two`)
  }
  // Also at once, before it has any words.
  await doc.open('')
  await doc.at('')
  await doc.type('1. one')
  await doc.press('Enter')
  await doc.type('- ')
  await doc.press('Enter')
  await is(doc, '1. one\n2. ')
})

test('a bullet that is typed below a number with too few spaces goes to its place, in a step of its own', async ({ doc }) => {
  await doc.open('1. one\n\n')
  await doc.at('one', { after: true })
  await doc.press('ArrowDown')
  await doc.type('  - ')
  await is(doc, '1. one\n   - \n')
  await doc.press('Mod+z')
  await is(doc, '1. one\n  - \n')
  await doc.press('Mod+Shift+z')
  await doc.type('a')
  await is(doc, '1. one\n   - a\n')
  // Below a bullet of it too; the spaces of the line above come from Enter.
  await doc.press('Enter', 'Backspace')
  await doc.type(' * ')
  await is(doc, '1. one\n   - a\n   * \n')
  // In Source all is as it is typed.
  await doc.open('1. one\n2. ')
  await doc.mode('Source')
  await doc.at('2. ', { after: true })
  await doc.type('- a')
  await is(doc, '1. one\n2. - a')
})

const SHORT = '1. test item 1\n  - a\n  - b\n2. test item 2\n  - x\n3. [ ] test 3\n  - c\n'

test('a list that begins with another number below a bullet is drawn, goes on and is ticked like any other', async ({ doc, page }) => {
  await doc.open(SHORT)
  for (const mode of ['Reading', 'Live']) {
    await doc.mode(mode)
    await expect(doc.body.locator('.md-item.md-seen'), mode).toHaveText(['1. ', '2. '])
    await expect(doc.body.locator('.md-dot'), mode).toHaveCount(4)
    // The words of the numbers stand below each other, and so do those of the bullets.
    const left = await doc.body.locator('.cm-line').evaluateAll((all) => all.slice(0, 7).map((e) => getComputedStyle(e).paddingInlineStart))
    expect(new Set(left).size, mode).toBe(1)
    expect(await doc.text()).toBe(SHORT)
  }
  await page.getByRole('checkbox').click()
  await is(doc, SHORT.replace('[ ]', '[x]'))
  await doc.press('Mod+z')
  await doc.at('item 2', { after: true })
  await doc.press('Enter')
  await is(doc, SHORT.replace('item 2\n', 'item 2\n3. \n'))
  await doc.type('more')
  await doc.press('Tab')
  await is(doc, SHORT.replace('item 2\n', 'item 2\n   1. more\n'))
  await doc.press('Shift+Tab')
  await is(doc, SHORT.replace('item 2\n', 'item 2\n3. more\n'))
})

test('Backspace on an empty bullet leaves an empty line, and the hint never lies under the caret', async ({ doc, page }) => {
  const hint = page.locator('.md-hint')
  /** From the caret to the first letter of the hint, in pixels. */
  const room = () => page.evaluate(async () => {
    const view = await globalThis.stand.view()
    const line = document.querySelector('.md-hint')
    const { font, content, insetInlineStart } = getComputedStyle(line, '::after')
    // The words that a pseudo-element has are nowhere on the page: the same spaces in an element of the same letters are as wide.
    const same = document.createElement('span')
    same.style.cssText = `position: absolute; white-space: pre; font: ${font}`
    same.textContent = /^"(\u00a0*)/.exec(content)[1]
    document.body.append(same)
    const at = line.getBoundingClientRect().left + parseFloat(insetInlineStart) + same.getBoundingClientRect().width
    same.remove()
    return at - view.coordsAtPos(view.state.selection.main.head).left
  })
  await doc.open('1. one\n   - a\n   - c')
  await doc.at('- c', { after: true })
  await doc.press('Enter')
  await is(doc, '1. one\n   - a\n   - c\n   - ')
  await doc.press('Backspace')
  await is(doc, '1. one\n   - a\n   - c\n')
  await expect(hint).toHaveCount(1)
  expect(await room()).toBe(0)
  await doc.press('Mod+z')
  await is(doc, '1. one\n   - a\n   - c\n   - ')
  for (const spaces of [' ', '   ', '     ', '\t', ' '.repeat(30)]) {
    await doc.open(`one\n\n${spaces}`)
    await doc.at(`\n${spaces}`, { after: true })
    // The caret is after the spaces: the last text is them.
    await expect(hint, JSON.stringify(spaces)).toHaveCount(1)
    const far = await room()
    expect(far, JSON.stringify(spaces)).toBeGreaterThanOrEqual(0)
    expect(far, JSON.stringify(spaces)).toBeLessThan(20)
  }
})

// ── Looks ──

test('a list that is indented by four spaces goes in and out and ends like any other', async ({ doc }) => {
  await doc.open('- one\n    - two\n- three\n')
  await doc.at('three', { after: true })
  await doc.press('Tab')
  await is(doc, '- one\n    - two\n    - three\n')
  await doc.press('Shift+Tab')
  await is(doc, '- one\n    - two\n- three\n')
  await doc.at('two', { after: true })
  await doc.press('Enter', 'Enter')
  await is(doc, '- one\n    - two\n- \n- three\n')
})

test('⌘B, ⌘I and ⌘K in the text and in a cell, each one step of undo', async ({ doc }) => {
  const text = `Some words here\n\n${TABLE}`
  for (const [key, a, b] of [['Mod+b', '**', '**'], ['Mod+i', '*', '*'], ['Mod+k', '[', '](address)']]) {
    await doc.open(text)
    await doc.at('words', { select: true })
    await doc.press(key)
    await is(doc, text.replace('words', `${a}words${b}`))
    await doc.press(key)
    await is(doc, text)
    await doc.press(key, 'Mod+z')
    await is(doc, text)
    await word(doc, cell(doc, 1, 0), 'two')
    await doc.press(key)
    await is(doc, text.replace('two', `${a}two${b}`))
    if (key === 'Mod+k') {
      await doc.type('x.md')
      await is(doc, text.replace('two', '[two](x.md)'))
      await doc.press('Mod+z')
    }
    await doc.press('Mod+z')
    await is(doc, text)
    await doc.press('Mod+Shift+z', key)
  }
})

test('formatting twice is where it was: spaces at the ends, several lines, a piece formatted in part', async ({ doc }) => {
  const text = 'One **two** three\n\n- four\n- *five* six\n\n| a | b |\n|---|---|\n| c | **d** |\n\nLast\n'
  await doc.open(text)
  for (const [from, to] of [[4, 17], [0, 40], [3, 11], [8, 14], [0, text.length], [40, 60]]) {
    for (const key of ['Mod+b', 'Mod+i']) {
      await doc.page.evaluate(async ([anchor, head]) => {
        const v = await globalThis.stand.view()
        v.focus()
        v.dispatch({ selection: { anchor, head } })
      }, [from, to])
      await doc.drawn()
      await doc.press(key)
      expect(await doc.text(), `${from} ${to}`).not.toBe(text)
      await doc.press(key)
      await is(doc, text)
    }
  }
})

test('`*`, `_` and a backtick go around what is selected, in the text and in a cell', async ({ doc }) => {
  for (const [sign, out] of [['*', '*'], ['_', '_'], ['`', '`']]) {
    const text = `Some words\n\n${TABLE}`
    await doc.open(text)
    await doc.at('words', { select: true })
    await doc.type(sign)
    await is(doc, text.replace('words', `${out}words${out}`))
    await word(doc, cell(doc, 1, 0), 'one')
    await doc.type(sign)
    await is(doc, text.replace('words', `${out}words${out}`).replace('one', `${out}one${out}`))
  }
  // Two of them are how one types `**`, each one step of undo.
  const text = `Some words\n\n${TABLE}`
  await doc.open(text)
  await doc.at('words', { select: true })
  await doc.type('**')
  await is(doc, text.replace('words', '**words**'))
  await word(doc, cell(doc, 1, 0), 'one')
  await doc.type('**')
  await is(doc, text.replace('words', '**words**').replace('one', '**one**'))
  await doc.press('Mod+z')
  await is(doc, text.replace('words', '**words**').replace('one', '*one*'))
  await doc.press('Mod+z', 'Mod+z')
  await is(doc, text.replace('words', '*words*'))
  // In code it is only typed.
  await doc.open('```\ncode\n```\n')
  await doc.at('code', { select: true })
  await doc.type('*')
  await is(doc, '```\n*\n```\n')
})

test('agentloft’s key for bold is used where it made bold, and only there', async ({ doc }) => {
  const text = `Some words\n\n${TABLE}\n\`\`\`\ncode\n\`\`\`\n`
  await doc.open(text)
  // The keys are on the page and not in the text.
  await doc.page.getByRole('button', { name: 'Outline' }).focus()
  expect(await doc.bold()).toBe(false)
  await doc.at('words', { select: true })
  expect(await doc.bold()).toBe(true)
  await is(doc, text.replace('words', '**words**'))
  expect(await doc.bold()).toBe(true)
  await word(doc, cell(doc, 1, 0), 'one')
  expect(await doc.bold()).toBe(true)
  await is(doc, text.replace('one', '**one**'))
  await doc.at('code', { select: true })
  expect(await doc.bold()).toBe(false)
  // An item that is only begun begins with bold words.
  await doc.open('- one\n')
  await doc.at('one', { after: true })
  await doc.press('Enter')
  expect(await doc.bold()).toBe(true)
  await doc.type('two')
  await is(doc, '- one\n- **two**\n')
  await doc.open(text.replace('one', '**one**'))
  await doc.at('words', { select: true })
  await doc.press('Mod+f')
  expect(await doc.bold()).toBe(false)
  await doc.press('Escape')
  await doc.mode('Reading')
  expect(await doc.bold()).toBe(false)
  await is(doc, text.replace('one', '**one**'))
  await doc.open(text, { readOnly: true })
  await doc.at('words', { select: true })
  expect(await doc.bold()).toBe(false)
  await doc.press('Mod+b', 'Mod+i', 'Mod+k')
  await doc.drawn()
  await expect(bar(doc)).toBeHidden()
  expect(await doc.text()).toBe(text)
})

// ── The bar ──

test('the bar: over what is selected, says how it looks, and goes away while one types', async ({ doc, page }) => {
  await doc.open('# Top\n\nWords\n\nSome **words** here\n')
  await word(doc, doc.body, 'here')
  await expect(bar(doc)).toBeVisible()
  await expect(button(doc, 'Bold')).toHaveAttribute('aria-pressed', 'false')
  const [box, line] = [await bar(doc).boundingBox(), await doc.body.locator('.cm-activeLine').boundingBox()]
  expect(box.y + box.height).toBeLessThanOrEqual(line.y + 2)
  await button(doc, 'Bold').click()
  await is(doc, '# Top\n\nWords\n\nSome **words here**\n')
  await expect(button(doc, 'Bold')).toHaveAttribute('aria-pressed', 'true')
  await button(doc, 'Bold').click()
  await is(doc, '# Top\n\nWords\n\nSome **words** here\n')
  await button(doc, 'Code').click()
  await is(doc, '# Top\n\nWords\n\nSome **words** `here`\n')
  await button(doc, 'Code').click()
  await button(doc, 'Strikethrough').click()
  await is(doc, '# Top\n\nWords\n\nSome **words** ~~here~~\n')
  await doc.type('x')
  await expect(bar(doc)).toBeHidden()
  await is(doc, '# Top\n\nWords\n\nSome **words** ~~x~~\n')
  // While the mouse selects it is not in its way.
  const at = await doc.body.locator('.cm-line').nth(2).boundingBox()
  await page.mouse.move(at.x + 70, at.y + 12)
  await page.mouse.down()
  await page.mouse.move(at.x + 100, at.y + 12, { steps: 4 })
  await doc.drawn()
  await expect(bar(doc)).toBeHidden()
  await page.mouse.up()
  await expect(bar(doc)).toBeVisible()
  await doc.mode('Reading')
  await expect(bar(doc)).toHaveCount(0)
})

test('the bar in a cell, and none for code', async ({ doc }) => {
  await doc.open(`${TABLE}\n\`\`\`\ncode\n\`\`\`\n`)
  await word(doc, cell(doc, 1, 0), 'two')
  await expect(bar(doc)).toBeVisible()
  await button(doc, 'Italic').click()
  await is(doc, `${TABLE.replace('two', '*two*')}\n\`\`\`\ncode\n\`\`\`\n`)
  await button(doc, 'Link').click()
  await doc.type('x.md')
  await is(doc, `${TABLE.replace('two', '*[two](x.md)*')}\n\`\`\`\ncode\n\`\`\`\n`)
  await word(doc, doc.body.locator('.md-raw').nth(1), 'code')
  await doc.drawn()
  await expect(bar(doc)).toBeHidden()
})

test('the bar by the keyboard: Alt+F10, the arrows, and Escape back to the text', async ({ doc }) => {
  await doc.open(`Some words\n\n${TABLE}`)
  await doc.at('words', { select: true })
  await expect(bar(doc)).toBeVisible()
  await doc.press('Alt+F10')
  await expect(button(doc, 'Bold')).toBeFocused()
  await doc.press('ArrowRight', 'Enter')
  await is(doc, `Some *words*\n\n${TABLE}`)
  await expect(button(doc, 'Italic')).toBeFocused()
  await doc.press('Escape')
  await expect(doc.body).toBeFocused()
  await word(doc, cell(doc, 1, 0), 'two')
  await doc.press('Alt+F10', 'Enter')
  await is(doc, `Some *words*\n\n${TABLE.replace('two', '*two*')}`)
  await doc.press('Escape')
  await expect(cell(doc, 1, 0).locator('.cm-content')).toBeFocused()
})

test('the bar is clear of agentloft’s button where notes are taken, and of the switch', async ({ doc, page }) => {
  await doc.open(`First words\n\nSome words\n\n${TABLE}\n${'More\n\n'.repeat(30)}`)
  await doc.notes([])
  await doc.drawn()
  const clear = async () => {
    await expect(bar(doc)).toBeVisible()
    await doc.drawn()
    // The place as agentloft counts it, from what the page tells it (sdk/editor/src/notes.ts, client/src/notes/Notes.tsx).
    const note = await page.evaluate(async () => {
      const v = await globalThis.stand.view()
      const { from, to } = v.state.selection.main
      const [top, bottom] = [v.documentTop + v.lineBlockAt(from).top, v.documentTop + v.lineBlockAt(to).bottom]
      return { x: v.coordsAtPos(from, 1)?.left ?? 0, y: top - 40 >= 4 ? top - 40 : bottom + 6, width: 150, height: 34 }
    })
    const [box, tools] = [await bar(doc).boundingBox(), await page.locator('#tools').boundingBox()]
    for (const other of [note, tools]) {
      const apart = box.x >= other.x + other.width || box.x + box.width <= other.x
        || box.y >= other.y + other.height || box.y + box.height <= other.y
      expect(apart, JSON.stringify({ box, other })).toBe(true)
    }
  }
  await doc.at('First words', { select: true })
  await clear()
  await doc.at('Some words', { select: true })
  await clear()
  await word(doc, cell(doc, 1, 0), 'two')
  await clear()
  await doc.scrollTo(40)
  await doc.at('Some words', { select: true })
  await clear()
  await doc.press('Mod+a')
  await clear()
})

test('what an input method writes is left alone', async ({ doc, page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium takes the words of an input method from a test')
  await doc.open('\n')
  await doc.at('')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: '/', selectionStart: 1, selectionEnd: 1 })
  await doc.drawn()
  await expect(menu(doc)).toBeHidden()
  await cdp.send('Input.insertText', { text: '/' })
  await is(doc, '/\n')
  await doc.open('Some words\n')
  await doc.at('words', { select: true })
  await cdp.send('Input.imeSetComposition', { text: '*', selectionStart: 1, selectionEnd: 1 })
  await cdp.send('Input.insertText', { text: '*' })
  await is(doc, 'Some *\n')
})
