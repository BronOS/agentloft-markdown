// Rows and columns: the handles, the `+` and their menus. Each act is one step to undo, and one goes on typing where it leaves the caret.

import { expect, test } from '../../testkit/page/test.mjs'

const DOC = 'Before the table\n\n| Name | Work | Notes |\n|---|---|---|\n| Alpha | 1 day | first |\n| Beta | 2 days | second |\n'
  + '| Gamma | 3 days | third |\n\nAfter the table\n'
const [HEAD, DASH, A, B, C] = DOC.split('\n').slice(2, 7)
/** The document with other lines as its table. */
const having = (...rows) => DOC.replace(/\| Name[^]*third \|/, rows.join('\n'))

const table = (doc, n = 0) => doc.page.locator('.md-table').nth(n)
const cell = (doc, r, c, n = 0) => table(doc, n).locator('tr').nth(r).locator('th, td').nth(c)
const hand = (doc, name, n = 0) => table(doc, n).locator(`.md-${{ column: 'ch', row: 'rh', addColumn: 'ac', addRow: 'ar' }[name]}`)
const pop = (doc) => doc.page.locator('.md-pop')
const item = (doc, words) => pop(doc).locator('.al-mi', { hasText: words })
const line = (doc) => table(doc).locator('.md-drop')
/** Where the keys are: a cell as `row,column`, a handle by its name, `menu`, `text`, or `none`. */
const on = (doc) => doc.page.evaluate(() => {
  const at = document.activeElement
  const td = at?.closest('td, th')
  if (td) return `${[...td.closest('table').rows].indexOf(td.parentElement)},${td.cellIndex}`
  if (at?.closest('.md-hands')) return at.getAttribute('aria-label')
  return at?.closest('.md-pop') ? 'menu' : at?.closest('.cm-editor') ? 'text' : 'none'
})
const isOn = (doc, where) => expect.poll(() => on(doc)).toBe(where)
const middle = async (at) => {
  const { x, y, width, height } = await at.boundingBox()
  return { x: x + width / 2, y: y + height / 2 }
}
/** By the mouse alone, as a hand does it. */
const press = async (doc, at) => {
  const { x, y } = await middle(at)
  await doc.page.mouse.move(x, y)
  await doc.page.mouse.click(x, y)
}
/** The mouse comes to a cell, and the handles to its row and column. */
const hover = async (doc, r, c, n = 0) => {
  const { x, y } = await middle(cell(doc, r, c, n))
  await doc.page.mouse.move(x, y)
  await doc.drawn()
}
/** Opens the menu of a cell's row or column. */
const menu = async (doc, kind, r, c) => {
  await hover(doc, r, c)
  await press(doc, hand(doc, kind))
  await expect(pop(doc)).toBeVisible()
}
const choose = async (doc, kind, r, c, words) => {
  await menu(doc, kind, r, c)
  await item(doc, words).click()
  // While it fades it still lies over what is below.
  await expect(doc.page.locator('.md-pop[role=menu]')).toHaveCount(0)
}
/** Takes hold of a handle and goes to a place, without letting go. */
const drag = async (doc, kind, r, c, to) => {
  await hover(doc, r, c)
  const { x, y } = await middle(hand(doc, kind))
  await doc.page.mouse.move(x, y)
  await doc.page.mouse.down()
  await doc.page.mouse.move(x + 6, y + 6)
  await doc.page.mouse.move(to.x, to.y, { steps: 4 })
}

// ── The + ──

test('+ adds a row and a column, and one types on in the new one', async ({ doc }) => {
  await doc.open(DOC)
  await hover(doc, 1, 1)
  await press(doc, hand(doc, 'addColumn'))
  await isOn(doc, '0,3')
  await doc.type('New')
  await hover(doc, 1, 1)
  await press(doc, hand(doc, 'addRow'))
  await isOn(doc, '4,0')
  await doc.type('R')
  const wide = [`${HEAD} New |`, `${DASH}---|`, `${A}  |`, `${B}  |`, `${C}  |`]
  expect(await doc.text()).toBe(having(...wide, '| R |  |  |  |'))
  // Four steps, and each undo takes one of them.
  await doc.press('Mod+z', 'Mod+z')
  expect(await doc.text()).toBe(having(...wide))
  await doc.press('Mod+z', 'Mod+z')
  expect(await doc.text()).toBe(DOC)
})

// ── The menus ──

/** Each act: its menu, the cell it is opened at, its words, the table after it, and where the caret is. */
const ACTS = [
  ['row', 2, 1, 'Insert above', [HEAD, DASH, A, '|  |  |  |', B, C], '2,0'],
  ['row', 2, 1, 'Insert below', [HEAD, DASH, A, B, '|  |  |  |', C], '3,0'],
  ['row', 0, 1, 'Insert below', [HEAD, DASH, '|  |  |  |', A, B, C], '1,0'],
  ['row', 2, 1, 'Move up', [HEAD, DASH, B, A, C], '1,1'],
  ['row', 2, 1, 'Move down', [HEAD, DASH, A, C, B], '3,1'],
  ['row', 2, 1, 'Delete the row', [HEAD, DASH, A, C], '2,1'],
  ['row', 3, 1, 'Delete the row', [HEAD, DASH, A, B], '2,1'],
  ['column', 2, 1, 'Insert to the left', ['| Name |  | Work | Notes |', '|---|---|---|---|', '| Alpha |  | 1 day | first |',
    '| Beta |  | 2 days | second |', '| Gamma |  | 3 days | third |'], '0,1'],
  ['column', 2, 1, 'Insert to the right', ['| Name | Work |  | Notes |', '|---|---|---|---|', '| Alpha | 1 day |  | first |',
    '| Beta | 2 days |  | second |', '| Gamma | 3 days |  | third |'], '0,2'],
  ['column', 2, 1, 'Move left', ['| Work | Name | Notes |', DASH, '| 1 day | Alpha | first |', '| 2 days | Beta | second |',
    '| 3 days | Gamma | third |'], '2,0'],
  ['column', 2, 1, 'Move right', ['| Name | Notes | Work |', DASH, '| Alpha | first | 1 day |', '| Beta | second | 2 days |',
    '| Gamma | third | 3 days |'], '2,2'],
  ['column', 2, 1, 'Align in the middle', [HEAD, '|---|:---:|---|', A, B, C], '2,1'],
  ['column', 2, 1, 'Align right', [HEAD, '|---|---:|---|', A, B, C], '2,1'],
  ['column', 2, 1, 'Line up the table', ['| Name  | Work   | Notes  |', '| ----- | ------ | ------ |', '| Alpha | 1 day  | first  |',
    '| Beta  | 2 days | second |', '| Gamma | 3 days | third  |'], '2,1'],
  ['column', 2, 2, 'Delete the column', ['| Name | Work |', '|---|---|',
    '| Alpha | 1 day |', '| Beta | 2 days |', '| Gamma | 3 days |'], '2,1'],
]
for (const [kind, r, c, words, rows, at] of ACTS) {
  test(`${words}, from the ${kind} at ${r},${c}: one step, and undo goes back to the cell`, async ({ doc }) => {
    await doc.open(DOC)
    // The caret is far away: an undo comes back to the table, and not there.
    await doc.at('Before')
    await choose(doc, kind, r, c, words)
    await isOn(doc, at)
    expect(await doc.text()).toBe(having(...rows))
    expect(await doc.edited()).toBe(having(...rows))
    await doc.type('x')
    await doc.press('Mod+z', 'Mod+z')
    expect(await doc.text()).toBe(DOC)
    await isOn(doc, `${r},${c}`)
    await doc.press('Mod+Shift+z')
    expect(await doc.text()).toBe(having(...rows))
  })
}

test('the caret stays between the same letters while its row or column moves', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 2, 1).click()
  await doc.press('Home', 'ArrowRight')
  // Over another cell of the row: the caret’s own is meant.
  await choose(doc, 'row', 2, 2, 'Move up')
  await isOn(doc, '1,1')
  await doc.type('x')
  await choose(doc, 'column', 0, 1, 'Move right')
  await isOn(doc, '1,2')
  await doc.type('y')
  expect(await doc.text()).toContain('| Beta | second | 2xy days |\n| Alpha |')
})

test('what can do nothing is off, and the menu says how a column stands', async ({ doc }) => {
  const off = async (kind, r, c) => {
    await menu(doc, kind, r, c)
    const all = await pop(doc).locator('.al-mi:disabled').allTextContents()
    const checked = await pop(doc).locator('[aria-checked=true]').allTextContents()
    await doc.press('Escape')
    await expect(pop(doc)).toHaveCount(0)
    return [...all, ...checked]
  }
  await doc.open(DOC.replace(DASH, '|---|:-:|---|'))
  expect(await off('row', 0, 0)).toEqual(['Insert above', 'Move up', 'Move down', 'Delete the row'])
  expect(await off('row', 1, 0)).toEqual(['Move up'])
  expect(await off('row', 3, 0)).toEqual(['Move down'])
  expect(await off('column', 1, 0)).toEqual(['Move left', 'Align left'])
  expect(await off('column', 1, 1)).toEqual(['Align in the middle'])
})

test('a table of one column keeps it', async ({ doc }) => {
  await doc.open('| a |\n|---|\n| b |\n')
  await menu(doc, 'column', 1, 0)
  await expect(pop(doc).locator('.al-mi:disabled')).toHaveText(['Move left', 'Move right', 'Delete the column'])
})

test('a table is deleted, and an undo brings it back with the caret in it', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 2, 0).click()
  await choose(doc, 'row', 2, 0, 'Delete the table')
  expect(await doc.text()).toBe('Before the table\n\n\n\nAfter the table\n')
  await isOn(doc, 'text')
  await doc.type('x')
  expect(await doc.text()).toBe('Before the table\n\nx\n\nAfter the table\n')
  await doc.press('Mod+z', 'Mod+z')
  expect(await doc.text()).toBe(DOC)
  await isOn(doc, '2,0')
})

test('that a table is lined up is said, and typing goes on', async ({ doc }) => {
  await doc.open(DOC)
  await choose(doc, 'column', 1, 1, 'Line up the table')
  await expect(pop(doc)).toHaveText('Lined up. Look at Source to see it')
  await isOn(doc, '1,1')
  await doc.type('!')
  expect(await doc.text()).toContain('1 day!')
  await expect(pop(doc)).toHaveCount(0, { timeout: 7000 })
})

test('a menu that closes without a choice gives the keys back, and a second press closes it', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 1, 1).click()
  await doc.press('Home', 'ArrowRight')
  await menu(doc, 'row', 1, 1)
  await isOn(doc, 'menu')
  await doc.press('Escape')
  await isOn(doc, '1,1')
  await doc.type('x')
  await menu(doc, 'row', 1, 1)
  await press(doc, hand(doc, 'row'))
  await expect(pop(doc)).toHaveCount(0)
  await expect(hand(doc, 'row')).toHaveAttribute('aria-expanded', 'false')
  await isOn(doc, '1,1')
  expect(await doc.text()).toBe(DOC.replace('1 day', '1x day'))
})

// ── By the keys ──

test('all of it by the keys: to the handles, along them, into a menu and back', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 2, 1).click()
  await expect(cell(doc, 2, 1).locator('.cm-content')).toHaveAttribute('aria-keyshortcuts', /^(Meta|Control)\+\/$/)
  await doc.press('Home', 'ArrowRight', 'Mod+/')
  await isOn(doc, 'Column: Work')
  for (const name of ['Row 2', 'Add a column', 'Add a row', 'Column: Work']) {
    await doc.press('ArrowRight')
    await isOn(doc, name)
  }
  // Back, to the same letters.
  await doc.press('Escape')
  await isOn(doc, '2,1')
  await doc.type('x')
  expect(await doc.text()).toBe(DOC.replace('2 days', '2x days'))
  await doc.press('Mod+z', 'Mod+/', 'ArrowRight', 'Enter')
  await isOn(doc, 'menu')
  // From a menu back to its handle.
  await doc.press('Escape')
  await isOn(doc, 'Row 2')
  await doc.press('ArrowDown')
  await isOn(doc, 'menu')
  // Insert above, Insert below, Move up.
  await doc.press('ArrowDown', 'ArrowDown', 'Enter')
  await isOn(doc, '1,1')
  expect(await doc.text()).toBe(having(HEAD, DASH, B, A, C))
  await doc.press('Mod+/', 'End', 'Enter')
  await isOn(doc, '4,0')
  await doc.press('Mod+/', 'Tab')
  await isOn(doc, '4,0')
})

test('a mouse that lies still takes no handle from the keys, whatever moves under it', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 2, 1).click()
  await doc.press('ArrowDown', 'Mod+/', 'ArrowRight')
  await isOn(doc, 'Row 3')
  // The text above the table grows, and the row above comes under the mouse.
  await doc.page.evaluate(async () => {
    const heard = new Promise((r) => addEventListener('pointerover', (e) => e.target.closest('tr')?.rowIndex === 1 && r(undefined)))
    const v = await globalThis.stand.view()
    v.dispatch({ changes: { from: 0, insert: 'one\n' } })
    await heard
  })
  await doc.drawn()
  await isOn(doc, 'Row 3')
  await doc.press('Tab')
  await isOn(doc, '3,1')
  // A mouse that moves has them again.
  await doc.press('Mod+/')
  await hover(doc, 1, 0)
  await isOn(doc, 'Column: Name')
})

test('Alt and an arrow move the row, as they do a line of the text', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 1, 1).click()
  await doc.press('Home', 'ArrowRight', 'Alt+ArrowDown', 'Alt+ArrowDown', 'Alt+ArrowDown')
  await isOn(doc, '3,1')
  await doc.type('x')
  const other = A.replace('1 day', '1x day')
  expect(await doc.text()).toBe(having(HEAD, DASH, B, C, other))
  for (let i = 0; i < 4; i++) await doc.press('Alt+ArrowUp')
  await isOn(doc, '1,1')
  expect(await doc.text()).toBe(having(HEAD, DASH, other, B, C))
  await cell(doc, 0, 1).click()
  await doc.press('Alt+ArrowDown')
  await isOn(doc, '0,1')
})

test('each has a name, also for the header and a column without one', async ({ doc }) => {
  await doc.open('| a \\| b |  |\n|---|---|\n| c | d |\n')
  await hover(doc, 0, 0)
  await expect(table(doc).getByRole('toolbar', { name: 'Rows and columns' }).getByRole('button')).toHaveCount(4)
  await expect(hand(doc, 'column')).toHaveAccessibleName('Column: a | b')
  await expect(hand(doc, 'row')).toHaveAccessibleName('Header row')
  await hover(doc, 1, 1)
  await expect(hand(doc, 'column')).toHaveAccessibleName('Column 2')
  await press(doc, hand(doc, 'row'))
  await expect(doc.page.getByRole('menu', { name: 'Row 1' })).toBeVisible()
})

// ── Dragging ──

test('a row is dragged to another place, and a line says where', async ({ doc, page }) => {
  await doc.open(DOC)
  const at = await middle(cell(doc, 3, 0))
  await drag(doc, 'row', 1, 1, { x: at.x, y: at.y + 8 })
  await expect(line(doc)).toBeVisible()
  await expect(table(doc).locator('.md-moving')).toHaveCount(3)
  const [mark, box] = [await line(doc).boundingBox(), await table(doc).locator('.md-around').boundingBox()]
  expect(Math.abs(mark.y + mark.height / 2 - (box.y + box.height))).toBeLessThan(3)
  await page.mouse.up()
  await isOn(doc, '3,1')
  expect(await doc.text()).toBe(having(HEAD, DASH, B, C, A))
  await expect(line(doc)).toBeHidden()
  await expect(table(doc).locator('.md-moving')).toHaveCount(0)
  // The click after it opens no menu.
  await expect(pop(doc)).toHaveCount(0)
  await doc.press('Mod+z')
  expect(await doc.text()).toBe(DOC)
  await isOn(doc, '1,1')
})

test('nothing goes above the header, and the header goes nowhere', async ({ doc, page }) => {
  await doc.open(DOC)
  const top = await middle(cell(doc, 0, 0))
  await drag(doc, 'row', 3, 0, { x: top.x, y: top.y - 20 })
  await page.mouse.up()
  await expect.poll(doc.text).toBe(having(HEAD, DASH, C, A, B))
  await doc.press('Mod+z')
  await drag(doc, 'row', 0, 0, await middle(cell(doc, 3, 0)))
  await expect(line(doc)).toBeHidden()
  await page.mouse.up()
  expect(await doc.text()).toBe(DOC)
})

test('a column is dragged both ways', async ({ doc, page }) => {
  await doc.open(DOC)
  const last = await middle(cell(doc, 0, 2))
  await drag(doc, 'column', 1, 0, { x: last.x + 20, y: last.y })
  await expect(line(doc)).toBeVisible()
  await page.mouse.up()
  await isOn(doc, '1,2')
  expect(await doc.text()).toContain('| Work | Notes | Name |\n|---|---|---|\n| 1 day | first | Alpha |')
  const first = await middle(cell(doc, 0, 0))
  await drag(doc, 'column', 1, 2, { x: first.x - 20, y: first.y })
  await page.mouse.up()
  await expect.poll(doc.text).toBe(DOC)
})

test('a drag that is let go at its place or out of the page, or ends with Escape, moves nothing', async ({ doc, page }) => {
  await doc.open(DOC)
  await cell(doc, 1, 1).click()
  const at = await middle(cell(doc, 3, 0))
  const home = await middle(cell(doc, 1, 0))
  const ends = [() => page.mouse.move(home.x, home.y), () => page.mouse.move(-30, at.y), () => doc.press('Escape')]
  for (const end of ends) {
    await drag(doc, 'row', 1, 1, at)
    await expect(line(doc)).toBeVisible()
    await end()
    await expect(line(doc)).toBeHidden()
    await page.mouse.up()
    await isOn(doc, '1,1')
    expect(await doc.text()).toBe(DOC)
    await expect(table(doc).locator('.md-moving')).toHaveCount(0)
    await expect(page.locator('html')).not.toHaveClass(/md-dragging/)
    await expect(pop(doc)).toHaveCount(0)
  }
})

test('the file changes on disk under a drag: another table ends it, words elsewhere do not', async ({ doc, page }) => {
  await doc.open(DOC)
  const at = await middle(cell(doc, 3, 0))
  await drag(doc, 'row', 1, 1, { x: at.x, y: at.y + 8 })
  await doc.disk(DOC.replace('After', 'Long after'))
  await expect(line(doc)).toBeVisible()
  await page.mouse.up()
  const moved = having(HEAD, DASH, B, C, A).replace('After', 'Long after')
  await expect.poll(doc.text).toBe(moved)

  await drag(doc, 'row', 1, 1, at)
  await expect(line(doc)).toBeVisible()
  const other = moved.replace('| Beta', '| New | x | y |\n| Beta')
  await doc.disk(other)
  await expect(line(doc)).toBeHidden()
  await page.mouse.up()
  expect(await doc.text()).toBe(other)

  await drag(doc, 'row', 1, 1, at)
  await doc.disk('Only words\n')
  await page.mouse.up()
  await expect(page.locator('html')).not.toHaveClass(/md-dragging/)
  expect(await doc.text()).toBe('Only words\n')
})

test('the file changes on disk under a menu: it closes when its table is another one', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 2, 0).click()
  await doc.press('End')
  await menu(doc, 'row', 2, 0)
  await doc.disk(DOC.replace('Before', 'Long before'))
  await expect(item(doc, 'Delete the row')).toBeVisible()
  await doc.disk(DOC.replace('| Alpha', '| New | x | y |\n| Alpha'))
  await expect(pop(doc)).toHaveCount(0)
  await isOn(doc, '3,0')
  await doc.type('!')
  expect(await doc.text()).toContain('| Beta! |')
})

// ── Where there is none, and on the screen ──

test('none of it in Reading and in a file that is only read', async ({ doc, page }) => {
  await doc.open(DOC)
  const live = await table(doc).boundingBox()
  await doc.mode('Reading')
  await hover(doc, 1, 1)
  await expect(page.locator('.md-hands, .md-drop')).toHaveCount(0)
  expect(await table(doc).boundingBox()).toEqual(live)
  await doc.open(DOC, { readOnly: true })
  await hover(doc, 1, 1)
  await expect(page.locator('.md-hands, .md-drop')).toHaveCount(0)
})

test('nothing moves when the handles come, and until then the text under them has the mouse', async ({ doc, page }) => {
  await doc.open(DOC)
  const places = () => page.locator('.cm-line, .md-table td, .md-table th').evaluateAll((all) => all.map((e) => {
    const { x, y, width, height } = e.getBoundingClientRect()
    return [x, y, width, height]
  }))
  await page.mouse.move(5, 500)
  const was = await places()
  await expect(hand(doc, 'addRow')).toHaveCSS('opacity', '0')
  await expect(hand(doc, 'addRow')).toHaveCSS('pointer-events', 'none')
  await hover(doc, 1, 1)
  await expect(hand(doc, 'addRow')).toHaveCSS('opacity', '1')
  expect(await places()).toEqual(was)
})

test('in a wide table the handle stays over what one sees of its column, and a drag scrolls', async ({ doc, page }) => {
  const row = (f) => `| ${Array.from({ length: 24 }, (_, i) => f(i)).join(' | ')} |`
  await doc.open(`Words\n\n${row((i) => `head ${i}`)}\n${row(() => '---')}\n${row((i) => `cell ${i}`)}\n`)
  const [around, scroll] = [table(doc).locator('.md-around'), table(doc).locator('.md-scroll')]
  const within = async () => {
    const [a, h] = [await around.boundingBox(), await hand(doc, 'column').boundingBox()]
    expect(h.x).toBeGreaterThanOrEqual(a.x - 1)
    expect(h.x + h.width).toBeLessThanOrEqual(a.x + a.width + 1)
  }
  const to = (x) => scroll.evaluate((e, left) => { e.scrollLeft = left }, x)
  await hover(doc, 1, 3)
  await within()
  // Else the browser says that the mouse is on another cell.
  await page.mouse.move(5, 500)
  await to(60)
  await doc.drawn()
  await within()
  await to(900)
  await expect(hand(doc, 'column')).toBeHidden()
  await to(0)
  await expect(hand(doc, 'column')).toBeVisible()

  const box = await around.boundingBox()
  await drag(doc, 'column', 1, 1, { x: box.x + box.width - 3, y: box.y + 10 })
  await expect.poll(() => scroll.evaluate((e) => e.scrollLeft + e.clientWidth >= e.scrollWidth - 1), { timeout: 15_000 }).toBe(true)
  await page.mouse.up()
  await isOn(doc, '1,23')
  expect(await doc.text()).toMatch(/\| head 23 \| head 1 \|\n/)
  await expect(cell(doc, 1, 23)).toBeInViewport({ ratio: .9 })
  expect(await doc.scroller.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
})

test('in a narrow panel all of it is on the screen, and a menu too', async ({ doc, page }) => {
  await page.setViewportSize({ width: 340, height: 300 })
  await doc.open(DOC)
  await hover(doc, 1, 0)
  for (const name of ['column', 'row', 'addColumn', 'addRow']) {
    const { x, width } = await hand(doc, name).boundingBox()
    expect([name, x >= 0, x + width <= 340]).toEqual([name, true, true])
  }
  expect(await doc.scroller.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await menu(doc, 'column', 1, 0)
  const { y, height } = await pop(doc).boundingBox()
  expect([y >= 0, y + height <= 300]).toEqual([true, true])
  await doc.press('End')
  await expect(item(doc, 'Delete the column')).toBeInViewport({ ratio: .9 })
})

test('tables in a quote and in a list: what stands before their lines stays', async ({ doc, page }) => {
  const text = '> words\n>\n> | a | b |\n> |---|---|\n> | c | d |\n> | e | f |\n\n- item\n\n  | g |\n  |---|\n  | h |\n  | i |\n'
  await doc.open(text)
  await choose(doc, 'row', 1, 1, 'Insert below')
  await isOn(doc, '2,0')
  await doc.type('n')
  await choose(doc, 'row', 1, 0, 'Move down')
  await isOn(doc, '2,0')
  expect(await doc.text()).toBe(text.replace('> | c | d |\n', '> | n |  |\n> | c | d |\n'))
  await choose(doc, 'row', 1, 0, 'Delete the table')
  await isOn(doc, 'text')
  expect(await doc.text()).toBe(text.replace(/> \| a[^]*?f \|\n/, '> \n'))
  // The other one is the first now.
  const at = await middle(cell(doc, 2, 0))
  await drag(doc, 'row', 1, 0, { x: at.x, y: at.y + 8 })
  await page.mouse.up()
  await isOn(doc, '2,0')
  expect(await doc.text()).toContain('  | g |\n  |---|\n  | i |\n  | h |\n')
  await choose(doc, 'row', 1, 0, 'Delete the table')
  await isOn(doc, 'text')
  expect(await doc.text()).toBe('> words\n>\n> \n\n- item\n\n\n')
})

test('a row without outer pipes goes to the end, right above an empty line, and the table stays one', async ({ doc }) => {
  await doc.open('a | b\n--- | ---\nc | d\ne | f\ng | h\n\nafter\n')
  await choose(doc, 'row', 2, 0, 'Move down')
  await isOn(doc, '3,0')
  expect(await doc.text()).toBe('a | b\n--- | ---\nc | d\ng | h\ne | f\n\nafter\n')
  const at = await middle(cell(doc, 3, 0))
  await drag(doc, 'row', 1, 0, { x: at.x, y: at.y + 8 })
  await doc.page.mouse.up()
  await expect.poll(doc.text).toBe('a | b\n--- | ---\ng | h\ne | f\nc | d\n\nafter\n')
})

test('each line keeps its own end when a row goes one down', async ({ doc }) => {
  await doc.open('| a |\r\n|---|\r\n| b |\n| c |\r\n| d |\r\n')
  await choose(doc, 'row', 1, 0, 'Move down')
  await isOn(doc, '2,0')
  expect(await doc.edited()).toBe('| a |\r\n|---|\r\n| c |\r\n| b |\n| d |\r\n')
})

// ── One thing after another ──

test('+ works after a drag, wherever that ended', async ({ doc, page }) => {
  await doc.open(DOC)
  await drag(doc, 'row', 1, 1, await middle(cell(doc, 2, 0)))
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await hover(doc, 1, 1)
  await press(doc, hand(doc, 'addRow'))
  await isOn(doc, '4,0')
  await drag(doc, 'column', 1, 0, await middle(cell(doc, 1, 1)))
  await page.mouse.up()
  await hover(doc, 1, 1)
  await press(doc, hand(doc, 'addColumn'))
  await isOn(doc, '0,3')
})

test('from one handle’s menu to the other’s: the second is the one that is open', async ({ doc }) => {
  await doc.open(DOC)
  await menu(doc, 'column', 2, 1)
  await press(doc, hand(doc, 'row'))
  await expect(pop(doc)).toHaveCount(1)
  await expect(pop(doc)).toHaveAccessibleName('Row 2')
  await expect(hand(doc, 'column')).toHaveAttribute('aria-expanded', 'false')
  await expect(table(doc).locator('.md-around')).toHaveClass(/md-busy/)
  // Another press closes it, and one more opens it.
  await press(doc, hand(doc, 'row'))
  await expect(pop(doc)).toHaveCount(0)
  await menu(doc, 'column', 2, 1)
  await press(doc, hand(doc, 'row'))
  await expect(pop(doc)).toHaveAccessibleName('Row 2')
  // The table is another one on the disk: the row that was meant has another number.
  await doc.disk(having(HEAD, DASH, '| New | x | y |', A, B, C))
  await expect(pop(doc)).toHaveCount(0)
})

test('a table that gets its first outer pipe stays drawn, and one types on in it', async ({ doc }) => {
  await doc.open('Top\n\na | b\n--- | ---\nc | d\n')
  await choose(doc, 'column', 1, 0, 'Insert to the left')
  await isOn(doc, '0,0')
  await doc.type('x')
  await expect(table(doc).locator('tr').nth(0).locator('th')).toHaveText(['x', 'a', 'b'])
  await doc.open('a | b\n--- | ---\n| c | dd |\n')
  await choose(doc, 'column', 1, 1, 'Line up the table')
  await isOn(doc, '0,0')
  await expect(table(doc)).toHaveCount(1)
  expect(await doc.text()).toBe('| a   | b   |\n| --- | --- |\n| c   | dd  |\n')
})
