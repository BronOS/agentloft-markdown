// What holds for a table whatever key or command comes: a deletion beside it leaves it as it is, what is selected in it is seen, and the
// file changes only by what somebody means to change.

import { expect, test } from '../../testkit/page/test.mjs'

const TABLE = '| a | b |\n|---|---|\n| c | d |'
const DOC = `Before\n\n${TABLE}\n\nAfter the table\n`

const table = (doc) => doc.page.locator('.md-table').first()
const cell = (doc, r, c) => table(doc).locator('tr').nth(r).locator('th, td').nth(c)
/** Where the keys are: a cell as `row,column`, `text`, or `none`. */
const on = (doc) => doc.page.evaluate(() => {
  const at = document.activeElement
  const td = at?.closest('td, th')
  if (td) return `${[...td.closest('table').rows].indexOf(td.parentElement)},${td.cellIndex}`
  return at?.closest('.al-find') ? 'find' : at?.closest('.cm-editor') ? 'text' : 'none'
})
const isOn = (doc, where) => expect.poll(() => on(doc)).toBe(where)
const end = async (doc, r, c) => {
  await cell(doc, r, c).click()
  await isOn(doc, `${r},${c}`)
  await doc.press('End')
}
/** Runs one of the editor's commands on the text, as its key does. */
const run = (doc, name) => doc.page.evaluate(async (n) => {
  const { commands } = await import('/sdk/1/editor.js')
  commands[n](await globalThis.stand.view())
}, name)
/** Selects in the text, by the words where it begins and ends. */
const select = (doc, from, to) => doc.page.evaluate(async ([a, b]) => {
  const v = await globalThis.stand.view()
  const text = v.state.doc.toString()
  v.focus()
  v.dispatch({ selection: { anchor: text.indexOf(a), head: text.indexOf(b) + b.length } })
}, [from, to])

// ── Deleting beside a table ──

const BACK = ['deleteCharBackward', 'deleteCharBackwardStrict', 'deleteGroupBackward', 'deleteLineBoundaryBackward', 'deleteLine']
const ON = ['deleteCharForward', 'deleteGroupForward', 'deleteToLineEnd', 'deleteLineBoundaryForward']

test('no way to delete back joins the line below to a table', async ({ doc }) => {
  for (const below of ['# Head', '> said', '- item', '\nAfter']) {
    const text = `${TABLE}\n${below}\n`
    await doc.open(text)
    for (const name of BACK.slice(0, -1)) {
      const at = text.indexOf(below.trim())
      await doc.at(below.trim())
      await run(doc, name)
      expect(await doc.text(), `${name} before ${below}`).toBe(text)
      // Into the table, or it stays.
      expect(['1,1', 'text']).toContain(await on(doc))
      if (await on(doc) === 'text') expect(await doc.caret()).toBe(at)
    }
  }
})

test('no way to delete on joins the line above to a table', async ({ doc }) => {
  for (const above of ['Words', '# Head', '> said', '']) {
    const text = `${above === '' ? 'Top.' : 'Top\n\n'}${above}\n${above === '' ? '\n' : ''}${TABLE}\n`
    await doc.open(text)
    for (const name of ON) {
      await doc.page.evaluate(async (at) => {
        const v = await globalThis.stand.view()
        v.focus()
        v.dispatch({ selection: { anchor: at } })
      }, 5 + above.length)
      await run(doc, name)
      expect(await doc.text(), `${name} after ${above}`).toBe(text)
      await isOn(doc, '0,0')
    }
  }
})

test('the empty line that keeps text out of a table stays, from both its sides', async ({ doc }) => {
  await doc.open(DOC)
  const at = DOC.indexOf('\nAfter')
  for (const name of [...ON, 'deleteLine']) {
    await doc.page.evaluate(async (pos) => {
      const v = await globalThis.stand.view()
      v.focus()
      v.dispatch({ selection: { anchor: pos } })
    }, at)
    await run(doc, name)
    expect(await doc.text(), name).toBe(DOC)
  }
  // With the keys, as somebody has them.
  await doc.at('After')
  await doc.press('Shift+Backspace')
  expect(await doc.text()).toBe(DOC)
  await doc.at('After')
  await doc.press(process.platform === 'darwin' ? 'Alt+Backspace' : 'Control+Backspace')
  expect(await doc.text()).toBe(DOC)
  // Words that are selected with it go, and it stays.
  await select(doc, '\nAfter', '\nAfter the ')
  await doc.press('Backspace')
  expect(await doc.text()).toBe(DOC.replace('After the ', ''))
})

test('what is no danger to a table is deleted as ever', async ({ doc }) => {
  await doc.open(`${TABLE}\n\n\nAfter the table\n\n\n${TABLE}\n`)
  await doc.at('After')
  await doc.press('Backspace')
  expect(await doc.text()).toBe(`${TABLE}\n\nAfter the table\n\n\n${TABLE}\n`)
  await doc.at('After the table', { after: true })
  await doc.press('Delete')
  expect(await doc.text()).toBe(`${TABLE}\n\nAfter the table\n\n${TABLE}\n`)
  await doc.at('After ', { after: true })
  await doc.press('Backspace')
  expect(await doc.text()).toBe(`${TABLE}\n\nAfterthe table\n\n${TABLE}\n`)
  // All of a table with what is around it.
  await doc.open(DOC)
  await select(doc, 'ore', 'Aft')
  await doc.press('Backspace')
  expect(await doc.text()).toBe('Befer the table\n')
})

/** Puts the caret at a place, or selects from there to another one. */
const put = (doc, anchor, head = anchor) => doc.page.evaluate(async ([a, b]) => {
  const v = await globalThis.stand.view()
  v.focus()
  v.dispatch({ selection: { anchor: a, head: b } })
}, [anchor, head])

test('a line right below a table that loses its mark is no row: an empty line comes between', async ({ doc }) => {
  for (const [mark, words] of [['# ', 'Head'], ['- ', 'item'], ['> ', 'said']]) {
    await doc.open(`${TABLE}\n${mark}${words}\n`)
    await put(doc, TABLE.length + 1, TABLE.length + 1 + mark.length)
    await doc.press('Backspace')
    expect(await doc.text(), mark).toBe(`${TABLE}\n\n${words}\n`)
    // And one goes on where one was.
    await doc.type('x')
    expect(await doc.text(), mark).toBe(`${TABLE}\n\nx${words}\n`)
    await doc.press('Mod+z', 'Mod+z')
    expect(await doc.text(), mark).toBe(`${TABLE}\n${mark}${words}\n`)
  }
  // The space alone makes a heading.
  await doc.open(`${TABLE}\n# Head\n`)
  await doc.at('Head')
  await run(doc, 'deleteCharBackward')
  expect(await doc.text()).toMatch(/\| c \| d \|\n\n#?Head\n$/)
  await expect(table(doc).locator('tr')).toHaveCount(2)
  // A line that goes away gives its place to the next one.
  await doc.open(`${TABLE}\n# Head\nText\n`)
  await doc.at('Head')
  await run(doc, 'deleteLine')
  expect(await doc.text()).toBe(`${TABLE}\n\nText\n`)
})

test('what is typed or pasted over the lines beside a table joins nothing to it', async ({ doc }) => {
  const after = DOC.indexOf('\nAfter')
  for (const write of [() => doc.type('x'), () => doc.paste({ 'text/plain': 'x' })]) {
    await doc.open(DOC)
    await put(doc, after, after + 3)
    await write()
    expect(await doc.text()).toBe(DOC.replace('\nAf', '\nx'))
    await doc.type('y')
    expect(await doc.text()).toBe(DOC.replace('\nAf', '\nxy'))
    await doc.open(DOC)
    await put(doc, 6, 8)
    await write()
    expect(await doc.text()).toBe(DOC.replace('Before', 'Beforex'))
    await doc.type('y')
    expect(await doc.text()).toBe(DOC.replace('Before', 'Beforexy'))
  }
  // Text that is dragged away with the empty line.
  await doc.open(DOC)
  await doc.page.evaluate(async (at) => {
    const v = await globalThis.stand.view()
    v.dispatch({ changes: [{ from: 0, insert: '\nAfter' }, { from: at, to: at + 6 }], userEvent: 'move.drop' })
  }, after)
  expect(await doc.text()).toBe(`\nAfterBefore\n\n${TABLE}\n\n the table\n`)
})

test('who writes a pipe right below a table means a row, and a fence above it takes it in', async ({ doc }) => {
  await doc.open(DOC)
  await put(doc, DOC.indexOf('\nAfter'))
  await doc.type('| x')
  expect(await doc.text()).toBe(DOC.replace('\n\nAfter', '\n|  x |\n\nAfter'))
  await expect(table(doc).locator('tr')).toHaveCount(3)
  await doc.open(DOC)
  await put(doc, 7)
  await doc.type('```')
  // With the fence that ends it the table stays one, and without that one it is code.
  expect(await doc.text()).toBe(DOC.replace('Before\n', 'Before\n```\n```'))
  await doc.press('ArrowDown', 'End', 'Backspace', 'Backspace', 'Backspace', 'Backspace')
  expect(await doc.text()).toBe(DOC.replace('Before\n', 'Before\n```'))
})

test('a line of the text that is moved stops at a table', async ({ doc }) => {
  await doc.open(DOC)
  await doc.at('After')
  await doc.press('Alt+ArrowUp', 'Alt+ArrowUp')
  expect(await doc.text()).toBe(DOC)
  const tight = `# Over\n${TABLE}\n# Under\n`
  await doc.open(tight)
  await doc.at('Under')
  await doc.press('Alt+ArrowUp')
  await doc.at('Over')
  await doc.press('Alt+ArrowDown')
  expect(await doc.text()).toBe(tight)
})

test('an empty line beside a table goes when nothing comes to the table by it', async ({ doc }) => {
  await doc.open(`\n${TABLE}\n`)
  await put(doc, 0)
  await doc.press('Delete')
  expect(await doc.text()).toBe(`${TABLE}\n`)
  await isOn(doc, '0,0')
  await doc.open(`\n${TABLE}\n`)
  await put(doc, 0)
  await run(doc, 'deleteLine')
  expect(await doc.text()).toBe(`${TABLE}\n`)
  for (const top of ['', 'Top\n\n']) {
    await doc.open(`${top}Words\n\n${TABLE}\n`)
    await put(doc, top.length, top.length + 7)
    await doc.press('Backspace')
    expect(await doc.text()).toBe(`${top}${TABLE}\n`)
  }
  await doc.open(`${TABLE}\n\n\nAfter\n`)
  await put(doc, TABLE.length + 1)
  await doc.press('Backspace')
  expect(await doc.text()).toBe(`${TABLE}\n\nAfter\n`)
  await isOn(doc, '1,1')
})

test('a list, a rule or a line of `=` begun right below a table leaves it a table', async ({ doc }) => {
  const is = async (text) => {
    expect(await doc.text()).toBe(text)
    await expect(table(doc)).toHaveCount(1)
    await expect(table(doc).locator('tr')).toHaveCount(2)
  }
  const below = TABLE.length + 1
  for (const words of ['- item', '---', '===', '-']) {
    for (const [lead, all] of [['', TABLE], ['> ', TABLE.replace(/^/gm, '> ')]]) {
      await doc.open(`${all}\n${lead}`)
      await put(doc, all.length + 1 + lead.length)
      for (let n = 1; n <= words.length; n++) {
        await doc.type(words[n - 1])
        await is(`${all}\n${lead.trim()}\n${lead}${words.slice(0, n)}`)
      }
    }
    await doc.open(`${TABLE}\n`)
    await put(doc, below)
    await doc.paste({ 'text/plain': words })
    await expect(table(doc)).toHaveCount(1)
    await is(`${TABLE}\n${words === '- item' ? '' : '\n'}${words}`)
  }
  // Typed over a line that ends the table, and what is left of one.
  await doc.open(`${TABLE}\n# Head\n`)
  await put(doc, below, below + 6)
  await doc.type('-')
  await is(`${TABLE}\n\n-\n`)
  await doc.open(`${TABLE}\n- item\n`)
  await put(doc, below + 1, below + 6)
  await doc.press('Backspace')
  await is(`${TABLE}\n\n-\n`)
})

test('the key for the next hit goes past those that are no cell’s', async ({ doc }) => {
  const two = `${DOC}\n${TABLE}\n\nlast --- one\n`
  await doc.open(two)
  await doc.at('Before')
  await doc.press('Mod+f')
  await doc.type('---')
  await doc.press('Enter', 'Escape')
  await isOn(doc, '0,0')
  for (const where of ['0,1', '0,0', '0,1']) {
    await doc.press('Mod+g')
    await isOn(doc, where)
  }
  await doc.press('Mod+g')
  await isOn(doc, 'text')
  expect(await doc.caret()).toEqual([two.indexOf('--- one'), two.indexOf('--- one') + 3])
  await doc.press('Mod+Shift+g')
  await isOn(doc, '0,1')
  await doc.press('Mod+Shift+g')
  await isOn(doc, '0,0')
  expect(await doc.text()).toBe(two)
})

// ── What is selected ──

test('what was selected over cells in Source is one cell’s in Live', async ({ doc }) => {
  await doc.open(DOC)
  await doc.mode('Source')
  await doc.at('c | d', { select: true })
  await doc.press('Mod+e')
  await isOn(doc, '1,0')
  await doc.type('q')
  expect(await doc.text()).toBe(DOC.replace('| c |', '| q |'))
  // In the line of dashes: at the head of the column.
  await doc.mode('Source')
  await doc.at('---|\n', { select: true })
  await doc.press('Mod+e')
  await isOn(doc, '0,1')
  await doc.type('z')
  expect(await doc.text()).toBe(DOC.replace('| c |', '| q |').replace('| b |', '| bz |'))
})

test('what was selected over the edge of a table in Source has all of it in Live', async ({ doc }) => {
  await doc.open(DOC)
  await doc.mode('Source')
  await select(doc, 'd |', 'After')
  await doc.press('Mod+e')
  await expect.poll(doc.caret).toEqual([DOC.indexOf('| a'), DOC.indexOf('After') + 5])
  await doc.type('q')
  expect(await doc.text()).toBe('Before\n\nq the table\n')
})

test('a hit of the find bar that is no cell’s is seen, and a key after it changes no more than a cell', async ({ doc }) => {
  await doc.open(DOC)
  await doc.at('Before')
  await doc.press('Mod+f')
  await doc.type('---')
  await doc.press('Enter')
  await expect(table(doc)).toHaveClass(/md-hit/)
  await doc.press('Escape')
  await isOn(doc, '0,0')
  await expect(table(doc)).not.toHaveClass(/md-hit/)
  await doc.type('q')
  expect(await doc.text()).toBe(DOC.replace('| a |', '| aq |'))
  await doc.at('Before')
  await doc.press('Mod+f', 'Mod+a')
  await doc.type('c |')
  await doc.press('Enter', 'Escape')
  await isOn(doc, '1,0')
  await doc.press('Backspace')
  expect(await doc.text()).toBe(DOC.replace('| a |', '| aq |').replace('| c |', '|  |'))
})

// ── The cell that is typed in ──

test('what the find bar replaces is written as a cell has it, one by one and all at once', async ({ doc, page }) => {
  const text = 'One and two\n\n| read and write | done |\n|---|---|\n| and | x |\n\nand on\n'
  const fill = async (what, by) => {
    await doc.open(text)
    await doc.at('One')
    await doc.press('Mod+f')
    const bar = page.locator('.cm-panels')
    await bar.getByRole('textbox', { name: 'Find' }).fill(what)
    await bar.getByRole('textbox', { name: 'Replace with' }).fill(by)
    return bar
  }
  const bar = await fill('and', '|')
  await bar.getByRole('button', { name: 'Replace all' }).click()
  await expect.poll(() => doc.text()).toBe('One | two\n\n| read \\| write | done |\n|---|---|\n| \\| | x |\n\n| on\n')
  await expect(page.locator('.md-table')).toHaveCount(1)
  const step = await fill('and', '|')
  await step.getByRole('button', { name: 'Next' }).click()
  for (const now of [
    'One | two\n\n| read and write | done |\n|---|---|\n| and | x |\n\nand on\n',
    'One | two\n\n| read \\| write | done |\n|---|---|\n| and | x |\n\nand on\n',
    'One | two\n\n| read \\| write | done |\n|---|---|\n| \\| | x |\n\nand on\n',
    'One | two\n\n| read \\| write | done |\n|---|---|\n| \\| | x |\n\n| on\n',
  ]) {
    await step.getByRole('button', { name: 'Replace', exact: true }).click()
    await expect.poll(() => doc.text()).toBe(now)
  }
  expect(await doc.edited()).toBe(await doc.text())
})

test('a `\\` right before the pipe after it does not take it, whatever spaces stand there', async ({ doc }) => {
  const tight = '|a|b|\n|---|---|\n|c|d|\n'
  await doc.open(tight)
  await end(doc, 1, 0)
  await doc.type(' \\')
  await doc.press('Escape')
  await expect(table(doc).locator('tr').nth(1).locator('td')).toHaveText(['c \\', 'd'])
  expect(await doc.text()).toBe(tight.replace('|c|', '|c \\ |'))
})

test('a `\\` before a pipe of the cell is deleted by one key', async ({ doc }) => {
  await doc.open('| a |\n|---|\n| b\\|c |\n')
  await cell(doc, 1, 0).click()
  await doc.press('Home', 'ArrowRight')
  await doc.type('\\')
  await expect(cell(doc, 1, 0)).toContainText('|c')
  await doc.press('Backspace')
  expect(await doc.text()).toBe('| a |\n|---|\n| b\\|c |\n')
  await doc.type('\\')
  await doc.press('Home', 'ArrowRight', 'Delete')
  expect(await doc.text()).toBe('| a |\n|---|\n| b\\|c |\n')
  await doc.type('x')
  expect(await doc.text()).toBe('| a |\n|---|\n| bx\\|c |\n')
})

test('columns that change places on disk take the open cell along', async ({ doc }) => {
  await doc.open('| Name | Work |\n|---|---|\n| one | two |\n| three | four |\n')
  await end(doc, 1, 0)
  await doc.disk('| Work | Name |\n|---|---|\n| two | one |\n| four | three |\n')
  await isOn(doc, '1,1')
  await expect(table(doc).locator('tr').nth(1).locator('td')).toHaveText(['two', 'one'])
  await doc.type('!')
  expect(await doc.text()).toBe('| Work | Name |\n|---|---|\n| two | one! |\n| four | three |\n')
})

test('Undo and Redo of a menu are the document’s', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.type('1')
  const menu = (inputType) => doc.page.evaluate((t) =>
    document.activeElement.dispatchEvent(new InputEvent('beforeinput', { inputType: t, bubbles: true, cancelable: true })), inputType)
  // Used, so the browser does nothing of its own.
  expect(await menu('historyUndo')).toBe(false)
  expect(await doc.text()).toBe(DOC)
  expect(await menu('historyRedo')).toBe(false)
  expect(await doc.text()).toBe(DOC.replace('| c |', '| c1 |'))
})

test('a cell that is scrolled far away keeps the keys, and what is typed goes into it', async ({ doc }) => {
  const long = `${DOC}${'\nSome words in a line.\n'.repeat(400)}`
  await doc.open(long)
  await end(doc, 1, 0)
  await doc.scrollTo(6000)
  await doc.drawn()
  // The editor keeps the line of its caret on the page, and the table with it.
  await isOn(doc, '1,0')
  await doc.type('xy')
  expect(await doc.text()).toBe(long.replace('| c |', '| cxy |'))
  await expect(cell(doc, 1, 0)).toBeInViewport()
  await doc.scrollTo(6000)
  await doc.drawn()
  await doc.press('Tab')
  await isOn(doc, '1,1')
  await expect(cell(doc, 1, 1)).toBeInViewport()
})

test('a row that is written anew on disk, in a file that is only a table: the cell there is typed in', async ({ doc }) => {
  await doc.open(TABLE)
  await end(doc, 1, 0)
  await doc.disk(TABLE.replace('| c | d |', '| new | words |'))
  await isOn(doc, '1,0')
  await doc.type('!')
  expect(await doc.text()).toBe(TABLE.replace('| c | d |', '| new! | words |'))
})

// ── The edges of the file ──

test('⌘Enter goes on below a table and with Shift above it, and makes the line when there is none', async ({ doc }) => {
  await doc.open(TABLE)
  await end(doc, 0, 0)
  await doc.press('Mod+Enter')
  await isOn(doc, 'text')
  await doc.type('end')
  expect(await doc.text()).toBe(`${TABLE}\n\nend`)
  await end(doc, 1, 1)
  await doc.press('Mod+Shift+Enter')
  await isOn(doc, 'text')
  await doc.type('top')
  expect(await doc.text()).toBe(`top\n${TABLE}\n\nend`)
  // An empty line that is there is the one.
  await doc.open(DOC)
  await end(doc, 0, 0)
  await doc.press('Mod+Enter')
  await isOn(doc, 'text')
  expect([await doc.text(), await doc.caret()]).toEqual([DOC, DOC.indexOf('\nAfter')])
  // And between a table and a heading one is made.
  await doc.open(`# One\n${TABLE}\n# Two\n`)
  await end(doc, 0, 0)
  await doc.press('Mod+Enter')
  await isOn(doc, 'text')
  await doc.type('x')
  expect(await doc.text()).toBe(`# One\n${TABLE}\n\nx\n# Two\n`)
})

test('a click in the empty space makes the line that is not there, and only there', async ({ doc, page }) => {
  await doc.open(TABLE)
  const box = await table(doc).boundingBox()
  await page.mouse.click(box.x + 200, box.y + box.height + 60)
  await isOn(doc, 'text')
  expect(await doc.text()).toBe(`${TABLE}\n`)
  await page.mouse.click(box.x + 200, box.y + box.height + 60)
  expect(await doc.text()).toBe(`${TABLE}\n`)
  await page.mouse.click(box.x + 200, box.y - 20)
  await isOn(doc, 'text')
  await doc.type('top')
  expect(await doc.text()).toBe(`top\n${TABLE}\n`)
  await doc.press('Mod+z', 'Mod+z')
  expect(await doc.text()).toBe(`${TABLE}\n`)
  await doc.open(TABLE, { readOnly: true })
  await page.mouse.click(box.x + 200, box.y + box.height + 60)
  expect(await doc.text()).toBe(TABLE)
})
