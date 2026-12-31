// The person's notes for an agent. The SDK's editor has them and marks them in the text; what is tested here is what this page adds: marks
// in cells, what is selected in them, and a folded part that has notes in it. The page hears where a note is, and never what it says.

import { expect, test } from '../../testkit/page/test.mjs'

const DOC = `# Plan

Some **bold words** and more.

## Part two

Text in part two.

| Name | Work | Notes |
|---|---|---|
| Alpha | 1 day long | **bold** and \`code\` a\\|b |
| Beta | 2 days | one<br>two |

\`\`\`js
const a = 1
\`\`\`

## Part three

The end.
`

/** A note as agentloft gives it: on these words, the first of them from `after` on. */
const note = (id, words, { text = DOC, after = '', number = id } = {}) => {
  const from = text.indexOf(words, text.indexOf(after))
  if (from < 0) throw new Error(`“${words}” is not in the text`)
  const at = (pos) => {
    const lines = text.slice(0, pos).split('\n')
    return [lines.length, lines.at(-1).length]
  }
  const [[line, column], [endLine, endColumn]] = [at(from), at(from + words.length)]
  return { id, number, line, column, endLine, endColumn, quote: words }
}
const table = (doc) => doc.page.locator('.md-table').first()
const cell = (doc, r, c) => table(doc).locator('tr').nth(r).locator('th, td').nth(c)
/** The words that are marked in a cell, or in all of the text. */
const marked = (at) => at.locator('.al-note').allTextContents()
const isMarked = (at, words) => expect.poll(() => marked(at)).toEqual(words)
const numbers = (doc) => doc.page.locator('.al-notes .al-num')
/** What the page said last is selected. */
const selected = async (doc) => (await doc.calls('selected')).at(-1)?.[0]?.quote ?? null
/** Where the page said last that the notes are: `line:column words`, by their ids. */
const moved = async (doc) => Object.fromEntries((await doc.calls('moved')).at(-1)?.[0]
  .map((n) => [n.id, n.gone ? 'gone' : `${n.line}:${n.column} ${n.quote}`]) ?? [])
/** What the browser itself shows as selected. */
const native = (doc) => doc.page.evaluate(() => getSelection()?.toString() ?? '')
/** The place right before or after some words on the page, in pixels. */
const spot = (at, words, end = false) => at.evaluate((e, [w, last]) => {
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
  for (let t = walk.nextNode(); t !== null; t = walk.nextNode()) {
    const i = t.nodeValue.indexOf(w)
    if (i < 0) continue
    const range = document.createRange()
    range.setStart(t, i)
    range.setEnd(t, i + w.length)
    const { left, right, top, height } = range.getBoundingClientRect()
    return { x: last ? right - .5 : left + .5, y: top + height / 2 }
  }
  throw new Error(`“${w}” is not there`)
}, [words, end])
const drag = async (doc, a, b) => {
  await doc.page.mouse.move(a.x, a.y)
  await doc.page.mouse.down()
  await doc.page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 3 })
  await doc.page.mouse.move(b.x, b.y, { steps: 3 })
  // A hand lets go of the button frames after its last move, and in each of them the editor looks at what the browser selects.
  await doc.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(undefined))))
  await doc.drawn()
  await doc.page.mouse.up()
}

// ── In cells ──

test('a note is marked in a cell as in the text, whatever its words are drawn as', async ({ doc }) => {
  await doc.open(DOC)
  const before = await doc.page.locator('.md-h2').first().boundingBox()
  await doc.notes([
    note(1, 'words** and'), note(2, 'pha'), note(3, 'day', { after: 'Alpha' }), note(4, 'bold** and `co', { after: 'Alpha' }),
    note(5, 'a\\|'), note(6, 'one<br>tw'), note(7, 'const a'),
  ])
  await isMarked(cell(doc, 1, 0), ['pha'])
  await isMarked(cell(doc, 1, 1), ['day'])
  await isMarked(cell(doc, 1, 2), ['bold', ' and ', 'co', 'a', '|'])
  await isMarked(cell(doc, 2, 2), ['one', 'tw'])
  await isMarked(cell(doc, 2, 0), [])
  await isMarked(doc.page.locator('.md-raw'), ['const a'])
  // Their numbers stand beside the table, and the text stands where it did.
  await expect(numbers(doc)).toHaveText(['1', '2', '3', '4', '5', '6', '7'])
  const [box, number] = [await table(doc).locator('.md-around').boundingBox(), await numbers(doc).nth(1).boundingBox()]
  expect(number.x + number.width).toBeLessThan(box.x)
  expect(box.x - number.x).toBeLessThan(70)
  expect(number.y).toBeGreaterThan(box.y)
  expect(number.y).toBeLessThan(box.y + box.height)
  expect((await doc.page.locator('.md-h2').first().boundingBox()).x).toBe(before.x)
  // A press on one goes to agentloft, and changes nothing here.
  await numbers(doc).nth(1).click()
  expect(await doc.calls('pressed')).toEqual([[2]])
  await doc.notes(null)
  await isMarked(doc.page, [])
  expect(await doc.edited()).toBe(null)
})

test('a cell that opens for typing has the same marks, and the next one too', async ({ doc }) => {
  await doc.open(DOC)
  await doc.notes([note(1, 'Al'), note(2, 'pha'), note(3, 'bold** and', { after: 'Alpha' })])
  await cell(doc, 1, 0).click()
  await isMarked(cell(doc, 1, 0).locator('.cm-content'), ['Al', 'pha'])
  // One that comes while the cell is open, and one that goes.
  await doc.notes([note(1, 'Al'), note(4, 'ph'), note(3, 'bold** and', { after: 'Alpha' }), note(0, 'a |', { after: 'ph', number: 0 })])
  await isMarked(cell(doc, 1, 0).locator('.cm-content'), ['Al', 'ph', 'a'])
  await expect(cell(doc, 1, 0).locator('.al-writing')).toHaveText('a')
  await doc.press('Tab', 'Tab')
  await isMarked(cell(doc, 1, 2).locator('.cm-content'), ['bold** and'])
  await isMarked(cell(doc, 1, 0).locator('.md-cell'), ['Al', 'ph', 'a'])
  await doc.press('Escape')
  await isMarked(cell(doc, 1, 2).locator('.md-cell'), ['bold', ' and'])
})

test('two notes on the same words, and a hit of the find bar in them, are all seen', async ({ doc }) => {
  await doc.open(DOC)
  await doc.notes([note(1, '1 day'), note(2, 'day long')])
  await isMarked(cell(doc, 1, 1), ['1 ', 'day', ' long'])
  await doc.at('Some')
  await doc.press('Mod+f')
  await doc.type('ay')
  await expect(cell(doc, 1, 1).locator('.cm-searchMatch')).toHaveText('ay')
  await isMarked(cell(doc, 1, 1), ['1 ', 'd', 'ay', ' long'])
  await doc.press('Escape')
  await isMarked(cell(doc, 1, 1), ['1 ', 'day', ' long'])
})

test('a note over several cells, over all of a table, and on its dashes', async ({ doc }) => {
  await doc.open(DOC)
  await doc.notes([note(1, 'long | **bold')])
  await isMarked(table(doc), ['long', 'bold'])
  const all = DOC.slice(DOC.indexOf('| Name'), DOC.indexOf('\n\n```js'))
  await doc.notes([note(2, all)])
  for (const [r, c] of [[0, 0], [0, 2], [1, 1], [2, 0], [2, 2]]) await expect(cell(doc, r, c).locator('.al-note').first()).toBeVisible()
  await expect(numbers(doc)).toHaveText(['2'])
  await doc.notes([note(3, '---|')])
  await isMarked(table(doc).locator('td, th'), [])
  await expect(table(doc).locator('.md-scroll')).toHaveClass(/al-note/)
  await doc.notes([])
  await expect(table(doc).locator('.md-scroll')).not.toHaveClass(/al-note/)
})

test('a note moves with what is typed above it, in its cell and in another cell of its row', async ({ doc }) => {
  await doc.open(DOC)
  await doc.notes([note(1, 'long'), note(2, 'two', { after: '<br>' })])
  await doc.at('Some')
  await doc.type('Now\n\n')
  await expect.poll(() => moved(doc)).toEqual({ 1: '13:16 long', 2: '14:25 two' })
  // Before it in its row.
  await cell(doc, 1, 0).click()
  await doc.press('End')
  await doc.type('bet')
  await isMarked(cell(doc, 1, 1), ['long'])
  // In its cell: before it, in it, and right after it, which is not on it any more.
  await cell(doc, 1, 1).click()
  await doc.press('Home')
  await doc.type('x ')
  await isMarked(cell(doc, 1, 1).locator('.cm-content'), ['long'])
  await doc.press('End', 'ArrowLeft')
  await doc.type('GG')
  await isMarked(cell(doc, 1, 1).locator('.cm-content'), ['lonGGg'])
  await doc.press('End')
  await doc.type('er')
  await isMarked(cell(doc, 1, 1).locator('.cm-content'), ['lonGGg'])
  await expect.poll(() => moved(doc)).toEqual({ 1: '13:21 lonGGg', 2: '14:25 two' })
  // Its words go, and an undo brings them back with it.
  await doc.press('Mod+a', 'Backspace')
  await expect.poll(async () => (await moved(doc))[1]).toBe('gone')
  await isMarked(table(doc), ['two'])
  await doc.press('Mod+z')
  await isMarked(cell(doc, 1, 1).locator('.cm-content'), ['lonGGg'])
  // And what another program writes above it.
  await doc.disk(`Top\n\n${await doc.text()}`)
  await isMarked(cell(doc, 1, 1).locator('.cm-content'), ['lonGGg'])
  await expect.poll(async () => (await moved(doc))[1]).toBe('15:21 lonGGg')
})

test('a row and a column go a step on with their notes', async ({ doc }) => {
  await doc.open(DOC)
  await doc.notes([note(1, '1 day')])
  await cell(doc, 1, 1).click()
  await doc.press('Alt+ArrowDown')
  await isMarked(cell(doc, 2, 1).locator('.cm-content'), ['1 day'])
  await doc.press('Alt+ArrowUp')
  await isMarked(cell(doc, 1, 1).locator('.cm-content'), ['1 day'])
  expect(await doc.text()).toBe(DOC)
  // With the caret in the row and the note on its neighbour.
  await cell(doc, 2, 1).click()
  await doc.press('Alt+ArrowUp')
  await isMarked(cell(doc, 2, 1), ['1 day'])
  await doc.press('Mod+z', 'Mod+/', 'Enter')
  await doc.page.getByRole('menuitem', { name: 'Move right' }).click()
  await isMarked(cell(doc, 1, 2), ['1 day'])
  expect(await doc.text()).toContain('| Alpha | **bold** and `code` a\\|b | 1 day long |')
})

/** The same short words again and again, as tables have them. */
const SAME = `| Name | Mail | Chat | Post |
|---|---|---|---|
| a | yes | yes | no |
| b | no | yes | yes |
| c | yes | no | yes |
| d | yes | yes | yes |
`
/** Moves the row or the column of a cell by its handle: `to` is the cell whose far side it is let go at. */
const move = async (doc, kind, [r, c], [toR, toC]) => {
  await cell(doc, r, c).hover()
  await doc.drawn()
  const hold = await table(doc).locator(kind === 'row' ? '.md-rh' : '.md-ch').boundingBox()
  const to = await cell(doc, toR, toC).boundingBox()
  const back = kind === 'row' ? toR < r : toC < c
  const end = kind === 'row' ? { x: hold.x + 5, y: to.y + (back ? 3 : to.height - 3) }
    : { x: to.x + (back ? 3 : to.width - 3), y: hold.y + 5 }
  await drag(doc, { x: hold.x + hold.width / 2, y: hold.y + hold.height / 2 }, end)
}
/** Which cells have marks, as `row,column`. */
const where = (doc) => table(doc).locator('tr').evaluateAll((rows) => rows.flatMap((tr, r) =>
  [...tr.cells].flatMap((td, c) => (td.querySelector('.al-note') ? [`${r},${c}`] : []))))
const areAt = (doc, cells) => expect.poll(() => where(doc)).toEqual(cells)

test('notes go any way along with a row, each on its own words, and back with an undo', async ({ doc }) => {
  await doc.open(SAME)
  const yes = (id, row, nth) => {
    const at = SAME.split('\n').findIndex((l) => l.startsWith(`| ${row} `)) + 1
    const column = [...SAME.split('\n')[at - 1].matchAll(/yes/g)][nth].index
    return { id, number: id, line: at, column, endLine: at, endColumn: column + 3, quote: 'yes' }
  }
  await doc.notes([yes(1, 'a', 1), yes(2, 'b', 1), yes(3, 'd', 0)])
  await areAt(doc, ['1,2', '2,3', '4,1'])
  await move(doc, 'row', [1, 0], [3, 0])
  expect(await doc.text()).toBe(SAME.replace(/(\| a .*\n)(\| b .*\n\| c .*\n)/, '$2$1'))
  await areAt(doc, ['1,3', '3,2', '4,1'])
  // What agentloft hears is where they are, so also a page that comes later has them there.
  await expect.poll(() => moved(doc)).toEqual({ 1: '5:12 yes', 2: '3:17 yes', 3: '6:6 yes' })
  await doc.press('Mod+z')
  await areAt(doc, ['1,2', '2,3', '4,1'])
  expect(await doc.text()).toBe(SAME)
  await doc.press('Mod+Shift+z')
  await areAt(doc, ['1,3', '3,2', '4,1'])
  // Up again, and a step where both have one.
  await move(doc, 'row', [3, 0], [1, 0])
  await areAt(doc, ['1,2', '2,3', '4,1'])
  await cell(doc, 1, 0).click()
  await doc.press('Alt+ArrowDown')
  await areAt(doc, ['1,3', '2,2', '4,1'])
  await expect.poll(() => moved(doc)).toEqual({ 1: '4:12 yes', 2: '3:17 yes', 3: '6:6 yes' })
})

test('notes go along with a column, whichever rows they are in', async ({ doc }) => {
  await doc.open(SAME)
  const at = (id, line, column, quote) => ({ id, number: id, line, column, endLine: line, endColumn: column + quote.length, quote })
  // Column 1 of one row and column 2 of another; then both in one row.
  await doc.notes([at(1, 3, 6, 'yes'), at(2, 4, 11, 'yes'), at(3, 6, 6, 'yes'), at(4, 6, 12, 'yes'), at(5, 1, 9, 'Mail')])
  await areAt(doc, ['0,1', '1,1', '2,2', '4,1', '4,2'])
  await move(doc, 'column', [1, 1], [1, 2])
  expect(await doc.text()).toContain('| Name | Chat | Mail | Post |')
  await areAt(doc, ['0,2', '1,2', '2,1', '4,1', '4,2'])
  await expect.poll(() => moved(doc)).toEqual({ 1: '3:12 yes', 2: '4:6 yes', 3: '6:12 yes', 4: '6:6 yes', 5: '1:16 Mail' })
  await doc.press('Mod+z')
  await areAt(doc, ['0,1', '1,1', '2,2', '4,1', '4,2'])
  await move(doc, 'column', [1, 1], [1, 3])
  await areAt(doc, ['0,3', '1,3', '2,1', '4,1', '4,3'])
})

test('a row or a column that is deleted has its notes again after an undo, on their own words', async ({ doc }) => {
  await doc.open(SAME)
  const note2 = { id: 7, number: 1, line: 3, column: 12, endLine: 3, endColumn: 15, quote: 'yes' }
  await doc.notes([note2])
  await areAt(doc, ['1,2'])
  for (const [handle, item] of [['.md-rh', 'Delete the row'], ['.md-ch', 'Delete the column']]) {
    await cell(doc, 1, 2).hover()
    await doc.drawn()
    await table(doc).locator(handle).click()
    await doc.page.getByRole('menuitem', { name: item }).click()
    await areAt(doc, [])
    await doc.press('Mod+z')
    await areAt(doc, ['1,2'])
    expect(await doc.text()).toBe(SAME)
  }
})

test('an undo finds its notes again also when another program wrote to the file meanwhile', async ({ doc }) => {
  const at = (id, line, column) => ({ id, number: id, line, column, endLine: line, endColumn: column + 3, quote: 'yes' })
  const above = (now) => doc.disk(`New words\n\n${now}`)
  for (const [act, goes] of [
    [async () => {
      await cell(doc, 1, 2).hover()
      await doc.drawn()
      await table(doc).locator('.md-rh').click()
      await doc.page.getByRole('menuitem', { name: 'Delete the row' }).click()
    }, []],
    [async () => {
      await cell(doc, 1, 2).hover()
      await doc.drawn()
      await table(doc).locator('.md-rh').click()
      await doc.page.getByRole('menuitem', { name: 'Delete the table' }).click()
    }, null],
    [() => move(doc, 'row', [1, 0], [3, 0]), ['3,2']],
    [() => move(doc, 'column', [1, 2], [1, 3]), ['1,3']],
  ]) {
    await doc.open(`${SAME}\nend\n`)
    await doc.notes([at(1, 3, 12)])
    await areAt(doc, ['1,2'])
    await act()
    if (goes !== null) await areAt(doc, goes)
    await above(await doc.text())
    await doc.press('Mod+z')
    expect(await doc.text()).toBe(`New words\n\n${SAME}\nend\n`)
    await areAt(doc, ['1,2'])
    await expect.poll(() => moved(doc)).toEqual({ 1: '5:12 yes' })
    if (goes === null) continue
    await doc.press('Mod+Shift+z')
    await areAt(doc, goes)
  }
})

test('what is selected in a cell is what a note would be on', async ({ doc }) => {
  await doc.open(DOC)
  await doc.notes([])
  await cell(doc, 1, 1).click()
  await expect.poll(() => selected(doc)).toBe(null)
  await drag(doc, await spot(cell(doc, 1, 1), '1 day'), await spot(cell(doc, 1, 1), '1 day', true))
  await expect.poll(() => selected(doc)).toBe('1 day')
  const [passage, box] = (await doc.calls('selected')).at(-1)
  expect(passage).toEqual({ line: 11, column: 10, endLine: 11, endColumn: 15, quote: '1 day' })
  const around = await table(doc).boundingBox()
  expect(Math.abs(box.top - around.y)).toBeLessThan(2)
  expect(Math.abs(box.bottom - around.y - around.height)).toBeLessThan(2)
  // Agentloft's button stands at the cell, not at the table's other side.
  expect(Math.abs(box.left - (await cell(doc, 1, 1).boundingBox()).x)).toBeLessThan(2)
  // The note that is written on it, while the keys are in agentloft's own field.
  await doc.notes([note(9, '1 day', { number: 0 })])
  await expect(cell(doc, 1, 1).locator('.al-writing')).toHaveText('1 day')
  await doc.notes([note(9, '1 day', { number: 1 })])
  await isMarked(cell(doc, 1, 1), ['1 day'])
  await expect(cell(doc, 1, 1).locator('.cm-content')).toBeFocused()
  await doc.press('End')
  await doc.type('!')
  expect(await doc.text()).toBe(DOC.replace('1 day long', '1 day long!'))
})

// ── To a note ──

test('a note is scrolled to in a cell far away and at the side, and stands out for a moment', async ({ doc }) => {
  const words = Array.from({ length: 14 }, (_, i) => `column${i}`)
  const wide = `| ${words.join(' | ')} |\n|${'---|'.repeat(14)}\n${Array.from({ length: 60 }, (_, r) =>
    `| ${words.map((_, i) => `r${r}c${i}`).join(' | ')} |`).join('\n')}\n`
  const text = `Top\n\n${'Some words.\n\n'.repeat(200)}${wide}`
  await doc.open(text)
  await doc.notes([note(1, 'r40c12', { text }), note(2, 'Top', { text })])
  await doc.reveal(1)
  const at = doc.page.locator('.md-table td', { hasText: 'r40c12' })
  await expect(at.locator('.al-flash')).toHaveText('r40c12')
  await expect(at).toBeInViewport({ ratio: 1 })
  await expect(at.locator('.al-flash')).toHaveCount(0)
  await isMarked(at, ['r40c12'])
  // The caret is where it was.
  expect(await doc.caret()).toBe(0)
  await doc.reveal(2)
  await expect(doc.page.locator('.cm-line', { hasText: 'Top' })).toBeInViewport()
})

test('a folded part says which notes are in it, and opens for the one that one goes to', async ({ doc }) => {
  await doc.open(DOC)
  await doc.notes([note(1, 'more'), note(2, 'part two'), note(3, '2 days'), note(4, 'The end')])
  const more = doc.page.locator('.md-more')
  const fold = (words) => doc.page.locator('.md-heading', { hasText: words }).locator('.md-fold').click({ force: true })
  await fold('Part two')
  await expect(more.locator('.md-num')).toHaveText(['2', '3'])
  await expect(more).toHaveAccessibleName('Show this part, with notes 2, 3')
  await expect(numbers(doc)).toHaveText(['1', '4'])
  // A note that comes or goes, and one in another part.
  await doc.notes([note(1, 'more'), note(3, '2 days'), note(4, 'The end')])
  await expect(more).toHaveAccessibleName('Show this part, with note 3')
  await doc.reveal(4)
  await expect(more).toHaveCount(1)
  await doc.reveal(3)
  await expect(more).toHaveCount(0)
  await expect(cell(doc, 2, 1).locator('.al-flash')).toHaveText('2 days')
  await expect(cell(doc, 2, 1)).toBeInViewport()
  // Folded again it stays so, also as the note stops to stand out.
  await fold('Part two')
  await expect(more).toHaveCount(1)
  await expect(doc.page.locator('.al-flash')).toHaveCount(0)
  await expect(more).toHaveCount(1)
  // One in another: both open.
  await doc.reveal(1)
  // The button of the caret's own line has the mark in its place.
  await doc.at('Some')
  await fold('Plan')
  await expect(more).toHaveAccessibleName('Show this part, with notes 1, 3, 4')
  await doc.reveal(3)
  await expect(more).toHaveCount(0)
  await expect(cell(doc, 2, 1).locator('.al-flash')).toBeVisible()
  // The … itself shows it as ever.
  await fold('Part two')
  await more.click()
  await expect(more).toHaveCount(0)
  expect(await doc.edited()).toBe(null)
})

// ── Where nobody types ──

for (const [where, given, mode] of [['Reading', {}, 'Reading'], ['a read-only file', { readOnly: true }, null]]) {
  test(`${where}: what one selects in a table is what a note would be on`, async ({ doc }) => {
    await doc.open(DOC, given)
    await doc.notes([])
    if (mode !== null) await doc.mode(mode)
    const at = (r, c, words, end) => spot(cell(doc, r, c), words, end)
    await drag(doc, await at(1, 1, '1 day'), await at(1, 1, '1 day', true))
    await expect.poll(() => selected(doc)).toBe('1 day')
    // All that one sees of a cell is all of it; a part is its letters.
    await drag(doc, await at(1, 2, 'bold'), await at(1, 2, '|', true))
    await expect.poll(() => selected(doc)).toMatch(/^\*?\*?bold\*\* and `code` a\\\|/)
    await drag(doc, await at(2, 2, 'one'), await at(2, 2, 'two', true))
    await expect.poll(() => selected(doc)).toBe('one<br>two')
    // Over two cells, and from the last to the first.
    await drag(doc, await at(2, 1, 'days', true), await at(2, 0, 'ta'))
    await expect.poll(() => selected(doc)).toBe('ta | 2 days')
    // Three clicks are a cell, wherever the browser says that they end.
    const { x, y } = await at(1, 0, 'Alpha')
    await doc.page.mouse.click(x + 8, y, { clickCount: 3 })
    await expect.poll(() => selected(doc)).toBe('Alpha')
    // The cell is drawn anew for the note, and the words stay selected.
    await doc.notes([note(9, 'Alpha', { number: 0 })])
    await expect(cell(doc, 1, 0).locator('.al-writing')).toHaveText('Alpha')
    await expect.poll(async () => (await native(doc)).trim()).toBe('Alpha')
    await doc.notes([])
    await expect.poll(() => selected(doc)).toBe('Alpha')
    // A click takes nothing any more.
    await doc.page.mouse.click(x + 8, y)
    await expect.poll(() => selected(doc)).toBe(null)
    // From the table into the text below it; a browser that takes the text for one that is typed in stops at the table's end.
    const below = await spot(doc.page.locator('.md-raw', { hasText: 'const a' }), 'const', true)
    await drag(doc, await at(2, 1, 'days'), below)
    await expect.poll(() => selected(doc)).toBe(`days | one<br>two${mode === null ? '' : ' |\n\n```js\nconst'}`)
    // And in the text alone.
    const line = doc.page.locator('.cm-line', { hasText: 'Text in' })
    await drag(doc, await spot(line, 'part'), await spot(line, 'part', true))
    await expect.poll(() => selected(doc)).toBe('part')
    expect(await doc.text()).toBe(DOC)
    expect(await doc.edited()).toBe(null)
  })
}

test('what is selected from a table into the text stays so when a note is drawn at its end', async ({ doc }) => {
  await doc.open(DOC)
  await doc.notes([])
  await doc.mode('Reading')
  const text = doc.page.locator('.cm-line', { hasText: 'Text in' })
  const end = doc.page.locator('.cm-line', { hasText: 'The end' })
  for (const [from, line, words, last, quote] of [
    // Down and up, with the note on all of the line and on a part of it: each time the line is made of other pieces.
    ['days', end, 'The', true, /^days \|[^]*\nThe$/], ['days', text, 'in', false, /^in part two[^]*\| 2$/],
  ]) {
    // A press on what is selected would take hold of it.
    await cell(doc, 1, 0).click()
    await expect.poll(() => selected(doc)).toBe(null)
    await drag(doc, await spot(cell(doc, 2, 1), from), await spot(line, words, last))
    await expect.poll(() => selected(doc)).toMatch(quote)
    const [caret, shown] = [await doc.caret(), await native(doc)]
    for (const on of [await line.textContent(), words]) {
      await doc.notes([note(1, on)])
      await isMarked(line, [on])
      await doc.drawn()
      expect(await native(doc)).toBe(shown)
      expect(await doc.caret()).toEqual(caret)
      expect(await selected(doc)).toMatch(quote)
      await doc.notes([])
    }
  }
})

test('notes are seen in Reading and in Source, and stay when the mode changes', async ({ doc }) => {
  await doc.open(DOC)
  await doc.notes([note(1, 'bold words'), note(2, 'Beta'), note(3, 'const a')])
  for (const mode of ['Reading', 'Source', 'Live']) {
    await doc.mode(mode)
    await isMarked(doc.page.locator('#text'), ['bold words', 'Beta', 'const a'])
    await expect(numbers(doc)).toHaveText(['1', '2', '3'])
  }
})
