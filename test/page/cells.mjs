// Cells of a table, typed in where they are. The document is the only truth, so what most of these tests look at is the text and where the
// keys are; what a table looks like is in a picture for a person's eyes.

import { expect, test } from '../../testkit/page/test.mjs'

const DOC = 'Before the table\n\n| Name | Work | Notes |\n|---|---|---|\n| Alpha | 1 day | **bold** and `code` |\n'
  + '| Beta | 2 days | [link](a.md) |\n\nAfter the table\n'

const table = (doc, n = 0) => doc.page.locator('.md-table').nth(n)
const cell = (doc, r, c, n = 0) => table(doc, n).locator('tr').nth(r).locator('th, td').nth(c)
/** Where the keys are: `row,column` with the table's number before it when it is not the first; `text`, or `none`. */
const on = (doc) => doc.page.evaluate(() => {
  const at = document.activeElement
  const td = at?.closest('td, th')
  if (td) {
    const n = [...document.querySelectorAll('.md-table')].indexOf(td.closest('.md-table'))
    return `${n > 0 ? `${n}:` : ''}${[...td.closest('table').rows].indexOf(td.parentElement)},${td.cellIndex}`
  }
  return at?.closest('.al-find') ? 'find' : at?.closest('.cm-editor') ? 'text' : 'none'
})
const isOn = (doc, where) => expect.poll(() => on(doc)).toBe(where)
/** A click at the end of a cell's text. */
const end = async (doc, r, c, n = 0) => {
  await cell(doc, r, c, n).click()
  await isOn(doc, `${n > 0 ? `${n}:` : ''}${r},${c}`)
  await doc.press('End')
}
/** A place in a cell's drawn text, in pixels. */
const spot = (at, words, offset) => at.evaluate((e, [w, o]) => {
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
  for (let t = walk.nextNode(); t !== null; t = walk.nextNode()) {
    const i = (t.nodeValue ?? '').indexOf(w)
    if (i < 0) continue
    const range = document.createRange()
    range.setStart(t, i + o)
    range.setEnd(t, i + o)
    const { left, top, height } = range.getBoundingClientRect()
    return { x: left, y: top + height / 2 }
  }
  throw new Error(`“${w}” is not in the cell`)
}, [words, offset])
/** Letters of an input method: what it has until now, and then the word. */
const compose = (doc, steps, word) => doc.page.evaluate(async ([all, last]) => {
  const at = document.activeElement
  const frame = () => new Promise((r) => requestAnimationFrame(() => r(undefined)))
  at.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }))
  const selection = getSelection()
  let node = null
  let from = 0
  let length = 0
  for (const step of [...all, last]) {
    if (node === null) {
      if (!selection.isCollapsed) selection.deleteFromDocument()
      node = selection.focusNode
      from = selection.focusOffset
      if (node.nodeType !== 3) {
        const text = document.createTextNode('')
        node.insertBefore(text, node.childNodes[from] ?? null)
        for (const br of node.querySelectorAll('br')) br.remove()
        node = text
        from = 0
      }
    }
    at.dispatchEvent(new CompositionEvent('compositionupdate', { bubbles: true, data: step }))
    node.nodeValue = node.nodeValue.slice(0, from) + step + node.nodeValue.slice(from + length)
    length = step.length
    selection.collapse(node, from + length)
    at.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: step, isComposing: true }))
    await frame()
  }
  at.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: last }))
  await frame()
  await new Promise((r) => setTimeout(r, 60))
}, [steps, word])

// ── What the trial had ──

test('a table is drawn, and opening it changes nothing', async ({ doc }) => {
  await doc.open(DOC, { files: ['a.md'] })
  await expect(table(doc)).toHaveCount(1)
  await expect(cell(doc, 1, 2).locator('.md-bold')).toHaveText('bold')
  await expect(cell(doc, 1, 2).locator('.md-code')).toHaveText('code')
  await expect(cell(doc, 0, 0)).toHaveText('Name')
  await expect(doc.body).not.toContainText('|')
  await cell(doc, 1, 1).click()
  await isOn(doc, '1,1')
  expect(await doc.text()).toBe(DOC)
  expect(await doc.edited()).toBe(null)
})

test('typing changes only the cell, and is handed over at once', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 1)
  await doc.type('s now')
  const now = DOC.replace('1 day', '1 days now')
  expect(await doc.text()).toBe(now)
  expect(await doc.edited()).toBe(now)
  expect(await on(doc)).toBe('1,1')
  expect(await doc.caret()).toBe(now.indexOf('1 days now') + 10)
})

test('a click puts the caret where it is, and a drag selects', async ({ doc, page }) => {
  await doc.open(DOC)
  const { x, y } = await spot(cell(doc, 1, 0), 'Alpha', 2)
  await page.mouse.click(x, y)
  await doc.type('X')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'AlXpha'))
  const [a, b] = [await spot(cell(doc, 2, 0), 'Beta', 1), await spot(cell(doc, 2, 0), 'Beta', 3)]
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 4 })
  await page.mouse.up()
  await doc.type('-')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'AlXpha').replace('Beta', 'B-a'))
})

test('a space at the end of a cell stays while one types on', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.type(' two')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'Alpha two'))
  await doc.type('  ')
  await doc.press('Backspace', 'Backspace')
  await doc.type('!')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'Alpha two!'))
})

test('a pipe and a new line are written as Markdown has them in a cell', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.type('|b')
  await doc.press('Shift+Enter')
  await doc.type('c')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'Alpha\\|b<br>c'))
  await expect(table(doc).locator('tr').nth(1).locator('td')).toHaveCount(3)
  // Each is one thing: one step, one Backspace.
  await doc.press('ArrowLeft', 'Backspace', 'ArrowLeft', 'Backspace')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'Alphabc'))
  // A `\` before a pipe is the person's own, and the pipe is still none of the row's.
  await end(doc, 2, 0)
  await doc.type('\\')
  await doc.type('|')
  await expect(table(doc).locator('tr').nth(2).locator('td')).toHaveCount(3)
  await doc.press('Tab')
  await expect(cell(doc, 2, 0)).toContainText('|')
})

test('undo and redo are the document’s, and the caret goes to the cell of what they change', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.type('1')
  await doc.press('Tab', 'End')
  // One undo is one cell, however fast somebody is.
  await doc.type('2')
  const [one, two] = [DOC.replace('Alpha', 'Alpha1'), DOC.replace('Alpha', 'Alpha1').replace('1 day', '1 day2')]
  expect(await doc.text()).toBe(two)
  await doc.press('Mod+z')
  expect(await doc.text()).toBe(one)
  await isOn(doc, '1,1')
  await doc.press('Mod+z')
  expect(await doc.text()).toBe(DOC)
  await isOn(doc, '1,0')
  expect(await doc.caret()).toBe(DOC.indexOf('Alpha') + 5)
  await doc.press('Mod+Shift+z')
  expect(await doc.text()).toBe(one)
  await doc.type('x')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'Alpha1x'))
})

test('undo from the text goes back into the cell', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.type('Q')
  await doc.press('Escape')
  await isOn(doc, 'text')
  await doc.press('Mod+z')
  expect(await doc.text()).toBe(DOC)
  await isOn(doc, '1,0')
  await doc.type('R')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'AlphaR'))
})

test('Tab goes through the cells and adds a row after the last', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 0, 0).click()
  const seen = []
  for (let i = 0; i < 9; i++) {
    seen.push(await on(doc))
    await doc.press('Tab')
  }
  expect(seen).toEqual(['0,0', '0,1', '0,2', '1,0', '1,1', '1,2', '2,0', '2,1', '2,2'])
  expect(await on(doc)).toBe('3,0')
  await doc.type('Gamma')
  expect(await doc.text()).toBe(DOC.replace('(a.md) |\n', '(a.md) |\n| Gamma |  |  |\n'))
  await doc.press('Shift+Tab')
  expect(await on(doc)).toBe('2,2')
  await cell(doc, 0, 0).click()
  await doc.press('Shift+Tab')
  expect(await on(doc)).toBe('0,0')
})

test('Tab selects what is in the cell, so that one types over it', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 1, 0).click()
  await doc.press('Tab')
  await doc.type('new')
  expect(await doc.text()).toBe(DOC.replace('1 day', 'new'))
})

test('Enter goes down, and after the last row adds one in the same column', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 0, 1).click()
  await doc.press('Enter')
  expect(await on(doc)).toBe('1,1')
  await doc.press('Enter', 'Enter')
  expect(await on(doc)).toBe('3,1')
  await doc.type('x')
  expect(await doc.text()).toBe(DOC.replace('(a.md) |\n', '(a.md) |\n|  | x |  |\n'))
  await doc.press('Mod+z', 'Mod+z')
  expect(await doc.text()).toBe(DOC)
})

test('the arrows go in, through and out, and change nothing', async ({ doc }) => {
  await doc.open(DOC)
  await doc.at('Before')
  await doc.press('ArrowDown')
  expect(await on(doc)).toBe('text')
  await doc.press('ArrowDown')
  await isOn(doc, '0,0')
  await doc.press('ArrowDown')
  await isOn(doc, '1,0')
  await doc.press('ArrowDown', 'ArrowDown')
  await isOn(doc, 'text')
  expect(await doc.caret()).toBe(DOC.indexOf('\nAfter'))
  await doc.press('ArrowUp')
  await isOn(doc, '2,0')
  await doc.press('Home', 'ArrowLeft')
  await isOn(doc, '1,2')
  await doc.press('End', 'ArrowRight')
  await isOn(doc, '2,0')
  await doc.press('ArrowUp', 'ArrowUp', 'ArrowUp')
  await isOn(doc, 'text')
  expect(await doc.caret()).toBe(DOC.indexOf('\n| Name'))
  // From side to side, too.
  await doc.press('ArrowRight')
  await isOn(doc, '0,0')
  await doc.press('Home', 'ArrowLeft')
  await isOn(doc, 'text')
  await doc.at('\nAfter')
  await doc.press('ArrowLeft')
  await isOn(doc, '2,2')
  await doc.press('End', 'ArrowRight')
  await isOn(doc, 'text')
  expect(await doc.text()).toBe(DOC)
})

test('Backspace and Delete beside a table enter it and delete nothing', async ({ doc }) => {
  await doc.open(DOC)
  await doc.at('\nAfter')
  await doc.press('Backspace')
  await isOn(doc, '2,2')
  // Without the empty line the text would become a row.
  await doc.at('After')
  await doc.press('Backspace')
  await isOn(doc, '2,2')
  await doc.at('\n| Name')
  await doc.press('Delete')
  await isOn(doc, '0,0')
  expect(await doc.text()).toBe(DOC)
})

test('the file changes on disk while one types in a cell', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.disk(DOC.replace('2 days', '3 days'))
  await doc.type('!')
  const one = DOC.replace('2 days', '3 days').replace('Alpha', 'Alpha!')
  expect(await doc.text()).toBe(one)
  await doc.disk(one.replace('| Alpha', '| New | x | y |\n| Alpha'))
  await isOn(doc, '2,0')
  await doc.type('?')
  expect((await doc.text()).split('\n')[5]).toBe('| Alpha!? | 1 day | **bold** and `code` |')
  await doc.disk('No table\n')
  await isOn(doc, 'text')
  await doc.type('z')
  expect(await doc.text()).toContain('z')
})

test('a row that begins like the open one is put above it on disk, or takes its place: the next key goes into the own row', async ({ doc }) => {
  const at = (/** @type {string} */ rows) => `| Status | Task |\n|---|---|\n${rows}\nText\n`
  const mine = '| open | write docs |\n'
  await doc.open(at(`${mine}| done | release |\n`))
  await end(doc, 1, 0)
  await doc.disk(at(`| open | fix login |\n${mine}| done | release |\n`))
  await isOn(doc, '2,0')
  await doc.type('!')
  expect(await doc.text()).toBe(at('| open | fix login |\n| open! | write docs |\n| done | release |\n'))

  // Two rows change places, and the first letters are the same.
  await doc.open(at(`${mine}| open | fix login |\n`))
  await end(doc, 1, 0)
  await doc.disk(at(`| open | fix login |\n${mine}`))
  await isOn(doc, '2,0')
  await doc.type('!')
  expect(await doc.text()).toBe(at('| open | fix login |\n| open! | write docs |\n'))

  // One that is the same all through: nobody can tell, and the cell closes.
  await doc.open(at(mine))
  await end(doc, 1, 0)
  await doc.disk(at(mine + mine))
  await expect(doc.page.locator('.md-table .cm-editor')).toHaveCount(0)
  await doc.type('typed')
  expect((await doc.text()).split('| open | write docs |')).toHaveLength(3)
})

test('an empty cell, and one that its row does not have yet', async ({ doc }) => {
  const short = '| a | b |\n|---|---|\n|  |\n'
  await doc.open(short)
  await cell(doc, 1, 0).click()
  await doc.type('one')
  await cell(doc, 1, 1).click()
  await isOn(doc, '1,1')
  expect(await doc.text()).toBe('| a | b |\n|---|---|\n| one |\n')
  await doc.type('two')
  expect(await doc.text()).toBe('| a | b |\n|---|---|\n| one | two |\n')
  await doc.press('Mod+z')
  expect(await doc.text()).toBe('| a | b |\n|---|---|\n| one |\n')
  await isOn(doc, '1,1')
  await doc.type('2')
  expect(await doc.text()).toBe('| a | b |\n|---|---|\n| one | 2 |\n')
})

test('who clears a cell clears no more than it', async ({ doc }) => {
  await doc.open('| a | b |\n|---|---|\n| c |  |\n|  |\n')
  for (const [r, c] of [[1, 0], [1, 1], [2, 0], [2, 1]]) {
    await cell(doc, r, c).click()
    await doc.press('Mod+a', 'Backspace', 'Mod+a', 'Backspace', 'Backspace', 'Delete', 'Mod+a', 'Delete')
    expect(await on(doc)).toBe(`${r},${c}`)
  }
  await doc.type('x')
  expect(await doc.text()).toBe('| a | b |\n|---|---|\n|  |  |\n|  | x |\n')
})

test('⌘B in a cell', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 1, 0).click()
  await doc.press('Mod+a', 'Mod+b')
  expect(await doc.text()).toBe(DOC.replace('Alpha', '**Alpha**'))
})

test('several lines pasted into a cell stay in it', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.paste({ 'text/plain': ' x|y\nz' })
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'Alpha x\\|y<br>z'))
})

// ── The document is the only truth ──

test('what somebody changes in many places at once leaves one in the cell', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 2, 1)
  await doc.press('ArrowLeft')
  // Before the table, a row above, the own row's other cells, a row below, and after it.
  const disk = DOC.replace('Before', 'Long before').replace('| Alpha | 1 day', '| Zero | 0 | - |\n| Alphas | 9 days')
    .replace('[link](a.md) |', '[other](b.md) |\n| End | 1 | 2 |').replace('After', 'Far after')
  await doc.disk(disk)
  await isOn(doc, '3,1')
  await doc.type('!')
  expect(await doc.text()).toBe(disk.replace('2 days', '2 day!s'))
  await expect(table(doc).locator('tr')).toHaveCount(5)
})

test('the own cell changes on disk, and the caret stays between the same letters', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.press('ArrowLeft')
  await doc.disk(DOC.replace('Alpha', 'The Alpha').replace('2 days', '3 days'))
  await isOn(doc, '1,0')
  await doc.type('-')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'The Alph-a').replace('2 days', '3 days'))
})

test('a column that comes, goes or moves on disk', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 1)
  const more = '| Id | Name | Work | Notes |\n|---|---|---|---|\n'
    + '| 1 | Alpha | 1 day | **bold** and `code` |\n| 2 | Beta | 2 days | [link](a.md) |\n'
  await doc.disk(`Before the table\n\n${more}\nAfter the table\n`)
  await isOn(doc, '1,2')
  await doc.type('s')
  expect(await doc.text()).toContain('| 1 | Alpha | 1 days | **bold**')
  await doc.disk('Before the table\n\n| Name | Notes |\n|---|---|\n| Alpha | **bold** and `code` |\n\nAfter the table\n')
  await isOn(doc, 'text')
})

test('the own row goes on disk: the keys go to the text, and into nobody else’s cell', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  const less = DOC.replace('| Alpha | 1 day | **bold** and `code` |\n', '')
  await doc.disk(less)
  await isOn(doc, 'text')
  await doc.type('typed')
  const now = await doc.text()
  expect(now).toContain('| Beta | 2 days | [link](a.md) |\n')
  expect(now.replace('typed', '').replace(/\n+/g, '\n')).toBe(less.replace(/\n+/g, '\n'))
  await expect(table(doc).locator('tr')).toHaveCount(2)
})

test('a row that goes on disk takes the keys with it, also where nothing but its words tells it from the next one', async ({ doc }) => {
  const gone = async (text, r, c, disk) => {
    await doc.open(text)
    await cell(doc, r, c).click()
    await doc.press('End')
    await doc.disk(disk)
    await expect(doc.page.locator('.md-table .cm-editor')).toHaveCount(0)
    await doc.type('typed')
    for (const line of disk.split('\n')) expect((await doc.text()).split('\n')).toContain(line)
  }
  const one = '| Tasks |\n|---|\n| first |\n| second |\n| third |\n'
  await gone(`${one}\nText\n`, 1, 0, `${one.replace('| first |\n', '')}\nText\n`)
  await gone(`${one}\nText\n`, 2, 0, `${one.replace('| second |\n', '')}\nText\n`)
  // Nothing but the table: then nothing has the keys.
  await gone(one.trimEnd(), 2, 0, one.trimEnd().replace('| second |\n', ''))
  // The other cells are the same ones too, and here the letters of the cell are the same.
  const two = '| a | b |\n|---|---|\n| x | 1 |\n| x | 2 |\n| y | 2 |\n'
  await gone(`${two}\nText\n`, 1, 1, `${two.replace('| x | 1 |\n', '')}\nText\n`)
  await gone(`${two}\nText\n`, 2, 1, `${two.replace('| x | 2 |\n', '')}\nText\n`)
  // One that only changed is still open.
  await doc.open(`${one}\nText\n`)
  await cell(doc, 1, 0).click()
  await doc.press('End')
  await doc.disk(`${one.replace('first', 'second')}\nText\n`)
  await isOn(doc, '1,0')
})

test('the table moves on disk, with text put above it', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.disk(`${'New words.\n\n'.repeat(50)}${DOC}`)
  await isOn(doc, '1,0')
  await doc.type('!')
  expect(await doc.text()).toBe(`${'New words.\n\n'.repeat(50)}${DOC.replace('Alpha', 'Alpha!')}`)
})

test('Reading and a file that is only read change by nothing in a cell', async ({ doc, page }) => {
  await doc.open(DOC, { files: ['a.md'] })
  await end(doc, 1, 0)
  await doc.mode('Reading')
  await expect(page.locator('.md-table .cm-editor')).toHaveCount(0)
  const tries = async () => {
    await cell(doc, 1, 1).click()
    await doc.type('x')
    await doc.press('Enter', 'Backspace', 'Delete', 'Mod+b', 'Mod+z', 'Tab')
    await doc.paste({ 'text/plain': 'pasted' })
    await cell(doc, 1, 1).evaluate((e) => {
      const data = new DataTransfer()
      data.setData('text/plain', 'dropped')
      e.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
    })
    expect(await doc.text()).toBe(DOC)
    await expect(page.locator('.md-table .cm-editor')).toHaveCount(0)
  }
  await tries()
  await doc.mode('Live')
  await doc.open(DOC, { readOnly: true })
  await tries()
  expect(await doc.edited()).toBe(null)
})

test('a file that becomes one that is only read takes nothing from an open cell', async ({ doc, page }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  // The cell has an editor of its own: what it wants is asked of the document, which refuses.
  await page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const { EditorState, StateEffect } = (await import('/sdk/1/editor.js')).state
    const cell = document.activeElement
    v.dispatch({ effects: StateEffect.appendConfig.of(EditorState.changeFilter.of(() => false)) })
    cell.focus()
  })
  await doc.type('x')
  await doc.press('Backspace', 'Mod+b', 'Shift+Enter')
  await doc.paste({ 'text/plain': 'pasted' })
  await compose(doc, ['k'], 'か')
  expect(await doc.text()).toBe(DOC)
  await expect(cell(doc, 1, 0)).toHaveText('Alpha')
})

test('an open cell closes when the file becomes one that is only read', async ({ doc, page }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await page.evaluate(async () => {
    const { EditorState, Prec, StateEffect } = (await import('/sdk/1/editor.js')).state
    const v = await globalThis.stand.view()
    v.dispatch({ effects: StateEffect.appendConfig.of(Prec.highest(EditorState.readOnly.of(true))) })
  })
  await isOn(doc, 'text')
  await expect(page.locator('.md-table .cm-editor')).toHaveCount(0)
  await doc.type('x')
  await cell(doc, 1, 0).click()
  await doc.type('x')
  expect(await doc.text()).toBe(DOC)
})

test('⌘E from a cell and back', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await doc.press('Mod+e')
  await isOn(doc, 'text')
  await expect(table(doc)).toHaveCount(0)
  await doc.press('Mod+e')
  await isOn(doc, '1,0')
})

// ── Typing ──

test('a word of an input method, in a cell and over what is selected', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 0)
  await compose(doc, ['k', 'か', 'かn'], '漢字')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'Alpha漢字'))
  await isOn(doc, '1,0')
  await doc.type('!')
  await doc.press('Tab')
  await compose(doc, ['e'], 'é')
  await doc.type('t')
  expect(await doc.text()).toBe(DOC.replace('Alpha', 'Alpha漢字!').replace('1 day', 'ét'))
  await doc.press('Tab', 'Tab', 'Tab', 'Tab', 'Tab')
  await isOn(doc, '3,0')
  // In an empty cell there is no text yet to write into.
  await compose(doc, ['s'], 'す')
  expect(await doc.text()).toContain('| す |  |  |')
})

test('a word that an input method is about to make stays when the table changes around it', async ({ doc, page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium takes the words of an input method from a test')
  await doc.open(DOC)
  await end(doc, 1, 0)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: 'か', selectionStart: 1, selectionEnd: 1 })
  await doc.disk(DOC.replace('Before', 'Long before').replace('2 days', '3 days').replace('| Alpha', '| New | x | y |\n| Alpha'))
  await cdp.send('Input.imeSetComposition', { text: 'かん', selectionStart: 2, selectionEnd: 2 })
  await cdp.send('Input.insertText', { text: '漢' })
  await doc.drawn()
  expect(await doc.text()).toContain('| New | x | y |\n| Alpha漢 | 1 day |')
  await isOn(doc, '2,0')
})

test('a row without pipes at its ends stays a row, whatever its cells become', async ({ doc }) => {
  const bare = 'a | b\n--- | ---\none | two\nthree | four\n'
  await doc.open(bare)
  await cell(doc, 1, 0).click()
  await doc.press('Mod+a', 'Backspace')
  await expect(table(doc).locator('tr')).toHaveCount(3)
  await doc.type('- x')
  await expect(table(doc).locator('tr')).toHaveCount(3)
  await cell(doc, 2, 1).click()
  await doc.press('Mod+a', 'Backspace')
  await doc.type('z')
  const rows = (await doc.text()).split('\n')
  expect(rows[2]).toBe('| - x | two')
  expect(rows[3]).toMatch(/^three \| z( \|)?$/)
  await expect(table(doc).locator('tr')).toHaveCount(3)
})

/** Tables as people write them. */
const WILD = [
  DOC,
  'a | b\n--- | ---\none | two\nthree\n',
  '| a | b\n|---|---\n| c\n|  |\n| \\| | `x\\|y` |',
  'Words\n| a | b |\n|:-:|--:|\n| c | d |\nlazy words\n',
  '> | a | b |\n> |---|---|\n> | c | d |\n> e | f\n\n- x\n\n  | g |\n  |---|\n  | h |\n',
]
test('whatever is typed into a cell, the table keeps its shape and its other cells, and undo gives the file back', async ({ doc }) => {
  test.setTimeout(120_000)
  // So many steps as the document's undo keeps.
  for (let n = 0; n < WILD.length * 3; n++) {
    const text = WILD[n % WILD.length]
    await doc.open(text)
    const wrong = await doc.page.evaluate(async ([start, seed]) => {
      const v = await globalThis.stand.view()
      let x = seed * 7919 + 1
      const any = (/** @type {number} */ to) => (x = (x * 48271) % 2147483647) % to
      const tables = () => [...document.querySelectorAll('.md-table table')]
      const all = () => tables().map((t) => [...t.rows].map((r) => [...r.cells].map((c) => c.textContent)))
      const soon = () => new Promise((r) => setTimeout(r))
      const WORDS = ['x', ' ', '|', '\\', '`', '*', 'é', '- ', '1. ', '# ', '> ', '<br>', '\n', 'a|b\n\\', '\\|',
        '[l](', '---', ':-', '=', '  ']
      for (let i = 0; i < 80; i++) {
        const t = tables()[any(tables().length)]
        const row = t.rows[any(t.rows.length)]
        const td = row.cells[any(row.cells.length)]
        const { left, top } = td.getBoundingClientRect()
        const o = { clientX: left + 5 + any(60), clientY: top + 8, bubbles: true, cancelable: true, button: 0, detail: 1 }
        if (document.activeElement.closest('td, th') !== td) {
          td.dispatchEvent(new MouseEvent('mousedown', o))
          document.dispatchEvent(new MouseEvent('mouseup', o))
        }
        if (document.activeElement.closest('td, th') !== td) return `${i}: the cell did not open`
        const before = all()
        const at = [tables().indexOf(t), [...t.rows].indexOf(row), td.cellIndex]
        const words = WORDS[any(WORDS.length)]
        if (any(4) === 0) getSelection().selectAllChildren(td.querySelector('.cm-content'))
        await soon()
        if (any(5) === 0) document.execCommand('delete')
        else if (/[\n|]/.test(words)) {
          const data = new DataTransfer()
          data.setData('text/plain', words)
          document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
        } else document.execCommand('insertText', false, words)
        await soon()
        const after = all()
        const told = `${i}: ${JSON.stringify(words)} in ${at}: ${JSON.stringify(v.state.doc.toString())}`
        if (document.activeElement.closest('td, th') !== td) return `the keys left the cell, ${told}`
        before[at[0]][at[1]][at[2]] = after[at[0]]?.[at[1]]?.[at[2]]
        if (JSON.stringify(before) !== JSON.stringify(after)) return `${JSON.stringify(before)} became ${JSON.stringify(after)}, ${told}`
      }
      const { undo } = (await import('/sdk/1/editor.js')).commands
      while (undo(v)) await soon()
      return v.state.doc.toString() === start ? '' : `undone it is ${JSON.stringify(v.state.doc.toString())}`
    }, [text, n + 1])
    expect(wrong, JSON.stringify(text)).toBe('')
  }
})

test('text typed on the empty line below a table becomes no row of it', async ({ doc }) => {
  await doc.open('| a |\n|---|\n| b |\n\nAfter\n')
  await doc.at('\nAfter')
  await doc.type('word')
  expect(await doc.text()).toBe('| a |\n|---|\n| b |\n\nword\nAfter\n')
  await expect(table(doc).locator('tr')).toHaveCount(2)
})

test('a table that somebody writes stays text until they go on below it', async ({ doc }) => {
  await doc.open('Words\n\n')
  await doc.press('Mod+End')
  await doc.at('Words\n\n', { after: true })
  // Enter at the end of a whole header makes the table at once (typing.mjs): this one has no pipe at its end.
  await doc.type('| a | b')
  await doc.press('Enter')
  await doc.type('|---|---|')
  await doc.parsed()
  await expect(table(doc)).toHaveCount(0)
  await doc.press('Enter')
  await doc.type('| c | d |')
  await doc.press('Enter')
  await doc.press('Enter')
  await doc.type('on')
  await expect(table(doc)).toHaveCount(1)
  expect(await doc.text()).toBe('Words\n\n| a | b\n|---|---|\n| c | d |\n\non')
})

test('a cell at the end of a long file, which the parser has not read yet', async ({ doc }) => {
  const words = 'Some **bold** words in a line, and a [link](a.md).\n\n'
  const text = `${words.repeat(8000)}${DOC}`
  await doc.open(text)
  await doc.body.click()
  await doc.press('Mod+End')
  await expect(table(doc)).toBeVisible()
  await end(doc, 1, 0)
  const typed = 'typed while it reads on'
  await doc.type(typed)
  await isOn(doc, '1,0')
  expect(await doc.text()).toBe(text.replace('Alpha', `Alpha${typed}`))
  // A change far above sets the parser back to there.
  await doc.disk((await doc.text()).replace('Some', 'All'))
  await doc.type('!')
  await isOn(doc, '1,0')
  expect(await doc.text()).toBe(text.replace('Alpha', `Alpha${typed}!`).replace('Some', 'All'))
})

// ── What is drawn ──

test('a hostile cell is shown as text', async ({ doc, page }) => {
  const evil = '<img src=x onerror=alert(1)><script>alert(2)</script><b onclick=alert(3)>b</b> [x](javascript:alert(4))'
  await doc.open(`| ${evil} |\n|---|\n| ${evil} |\n`)
  for (const r of [0, 1]) await expect(cell(doc, r, 0)).toHaveText(evil)
  await expect(page.locator('.md-table :is(img, script, b, a, .md-link)')).toHaveCount(0)
  await cell(doc, 1, 0).click()
  await isOn(doc, '1,0')
  await expect(cell(doc, 1, 0)).toHaveText(evil)
})

test('links in a cell open by a click and by the keys, and tell when a file is not there', async ({ doc }) => {
  await doc.open('| a | b |\n|---|---|\n| [file](a.md) | [none](no.md) and **[web](https://example.com/x)** |\n', { files: ['a.md'] })
  await expect(cell(doc, 1, 1).locator('.md-gone')).toHaveText('none')
  await cell(doc, 1, 0).locator('.md-link').click()
  await cell(doc, 1, 1).getByText('web').click()
  expect((await doc.calls('openLink')).map(([to]) => to)).toEqual(['a.md', 'https://example.com/x'])
  expect(await on(doc)).not.toBe('1,0')
  // Beside the link one types.
  const { x, y, width, height } = await cell(doc, 1, 0).boundingBox()
  await doc.page.mouse.click(x + width - 4, y + height / 2)
  await isOn(doc, '1,0')
  await doc.press('Home', 'ArrowRight', 'ArrowRight', 'Alt+Enter')
  await expect.poll(async () => (await doc.calls('openLink')).length).toBe(3)
  await doc.mode('Reading')
  await cell(doc, 1, 0).locator('.md-link').focus()
  await doc.press('Enter')
  await expect.poll(async () => (await doc.calls('openLink')).length).toBe(4)
})

test('a picture in a cell', async ({ doc }) => {
  await doc.open('| a |\n|---|\n| ![a cat](cat.png) words |\n')
  await expect(cell(doc, 1, 0).locator('.md-picture')).toHaveCount(1)
  await expect(cell(doc, 1, 0)).toContainText('words')
})

test('tables in a quote, a callout and a list are drawn and typed in', async ({ doc }) => {
  const text = '> words\n>\n> | a | b |\n> |---|---|\n> | c | d |\n\n'
    + '> [!NOTE] Said\n> | a |\n> |---|\n> | e |\n\n- item\n\n  | a |\n  |---|\n  | f |\n'
  await doc.open(text)
  await expect(doc.page.locator('.md-table')).toHaveCount(3)
  await end(doc, 1, 1)
  await doc.type('1')
  await doc.press('Tab')
  await doc.type('n')
  await end(doc, 1, 0, 1)
  await doc.type('2')
  await end(doc, 1, 0, 2)
  await doc.type('3')
  await doc.press('Enter')
  await doc.type('g')
  expect(await doc.text()).toBe(text.replace('| c | d |', '| c | d1 |\n> | n |  |').replace('| e |', '| e2 |')
    .replace('| f |', '| f3 |\n  | g |'))
})

test('a heading folds over a table, also from a cell of it', async ({ doc }) => {
  await doc.open('# One\n\n| a |\n|---|\n| b |\n\n# Two\n\nlast\n')
  await end(doc, 1, 0)
  await doc.press(process.platform === 'darwin' ? 'Meta+Alt+BracketLeft' : 'Control+Shift+BracketLeft')
  await expect(doc.page.locator('.md-table')).toHaveCount(0)
  await isOn(doc, 'text')
  await doc.press(process.platform === 'darwin' ? 'Meta+Alt+BracketRight' : 'Control+Shift+BracketRight')
  await expect(doc.page.locator('.md-table')).toHaveCount(1)
  await cell(doc, 1, 0).click()
  await doc.type('x')
  expect(await doc.text()).toContain('x')
})

// ── The edges of the file, and tables beside tables ──

test('a file that is only a table: an arrow alone never changes it', async ({ doc }) => {
  const only = '| a | b |\n|---|---|\n| c | d |'
  await doc.open(only)
  await cell(doc, 1, 1).click()
  await doc.press('Escape')
  await isOn(doc, 'none')
  await end(doc, 1, 1)
  await doc.press('ArrowDown', 'ArrowRight')
  await isOn(doc, '1,1')
  await cell(doc, 0, 0).click()
  await doc.press('Home', 'ArrowUp', 'ArrowLeft')
  await isOn(doc, '0,0')
  expect(await doc.text()).toBe(only)
  expect(await doc.edited()).toBe(null)
})

test('two tables with only an empty line between them', async ({ doc }) => {
  await doc.open('| a |\n|---|\n| b |\n\n| c |\n|---|\n| d |\n')
  await end(doc, 1, 0)
  await doc.press('ArrowDown')
  await isOn(doc, 'text')
  await doc.press('ArrowDown')
  await isOn(doc, '1:0,0')
  await doc.press('ArrowUp', 'ArrowUp')
  await isOn(doc, '1,0')
  await doc.type('1')
  await end(doc, 0, 0, 1)
  await doc.type('2')
  expect(await doc.text()).toBe('| a |\n|---|\n| b1 |\n\n| c2 |\n|---|\n| d |\n')
})

test('no key is lost in the way over tables', async ({ doc }) => {
  await doc.open('First\n\n| a |\n|---|\n| b |\n\n| c |\n|---|\n| d |\n\nLast\n')
  await doc.at('First')
  const downs = []
  for (let i = 0; i < 8; i++) {
    await doc.press('ArrowDown')
    downs.push(await on(doc))
  }
  expect(downs).toEqual(['text', '0,0', '1,0', 'text', '1:0,0', '1:1,0', 'text', 'text'])
  expect(await doc.caret()).toBe((await doc.text()).indexOf('Last'))
  // With Shift the selection goes over a table, and is not held by it.
  await doc.at('First')
  for (let i = 0; i < 8; i++) await doc.press('Shift+ArrowDown')
  const [from, to] = await doc.caret()
  expect([from, to > (await doc.text()).indexOf('| d |')]).toEqual([0, true])
})

// ── Find, select, copy ──

test('find goes into cells and out again', async ({ doc }) => {
  await doc.open(`day one\n\n${DOC}`)
  await doc.at('day one')
  await doc.press('Mod+f')
  await doc.type('day')
  await doc.press('Enter')
  await expect(table(doc).locator('.cm-searchMatch').first()).toBeVisible()
  await doc.press('Enter')
  await isOn(doc, 'find')
  await expect(table(doc).locator('.cm-searchMatch-selected')).toHaveCount(1)
  await doc.press('Escape')
  await expect.poll(() => on(doc)).toMatch(/^[12],1$/)
  await expect(table(doc).locator('.cm-searchMatch')).toHaveCount(0)
  await doc.type('D')
  expect(await doc.text()).toMatch(/\| [12] D/)
})

/** What a copy gives. */
const copied = (doc) => doc.page.evaluate(() => {
  const data = new DataTransfer()
  document.activeElement.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }))
  return data.getData('text/plain')
})

test('a table is copied as Markdown, and a cell as its text', async ({ doc }) => {
  await doc.open(DOC)
  await cell(doc, 1, 0).click()
  await doc.press('Mod+a')
  expect(await copied(doc)).toBe('Alpha')
  await doc.press('Mod+a')
  await isOn(doc, 'text')
  expect(await copied(doc)).toBe(DOC)
  await doc.at(DOC.slice(DOC.indexOf('| Name'), DOC.indexOf('\n\nAfter')), { select: true })
  expect(await copied(doc)).toBe(DOC.slice(DOC.indexOf('| Name'), DOC.indexOf('\n\nAfter')))
  expect(await on(doc)).toBe('text')
  await doc.press('Backspace')
  expect(await doc.text()).toBe('Before the table\n\n\n\nAfter the table\n')
})

// ── On the screen ──

test('a wide table scrolls by itself, and the caret is always seen', async ({ doc, page }) => {
  const row = (f) => `| ${Array.from({ length: 30 }, (_, i) => f(i)).join(' | ')} |`
  await doc.open(`Words\n\n${row((i) => `head ${i}`)}\n${row(() => '---')}\n${row((i) => `cell ${i}`)}\n`)
  const scroll = table(doc).locator('.md-scroll')
  expect(await scroll.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true)
  expect(await doc.scroller.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await cell(doc, 1, 0).click()
  for (let i = 0; i < 29; i++) await doc.press('Tab')
  await isOn(doc, '1,29')
  await expect(cell(doc, 1, 29)).toBeInViewport({ ratio: .9 })
  await page.keyboard.press('Shift+Tab')
  await isOn(doc, '1,28')
})

test('a table longer than the screen: the row that one is in is seen', async ({ doc }) => {
  const rows = Array.from({ length: 200 }, (_, i) => `| row ${i} | x |`).join('\n')
  await doc.open(`Words\n\n| a | b |\n|---|---|\n${rows}\n\nEnd\n`)
  await doc.at('row 150 ')
  await isOn(doc, '151,0')
  await expect(cell(doc, 151, 0)).toBeInViewport()
  for (let i = 0; i < 30; i++) await doc.press('ArrowDown')
  await isOn(doc, '181,0')
  await expect(cell(doc, 181, 0)).toBeInViewport()
})

test('from Live to Source and back one is in the same cell', async ({ doc }) => {
  await doc.open(DOC)
  await end(doc, 1, 1)
  await doc.mode('Source')
  await isOn(doc, 'text')
  await doc.type('s')
  await doc.mode('Live')
  await isOn(doc, '1,1')
  await doc.type('!')
  expect(await doc.text()).toBe(DOC.replace('1 day', '1 days!'))
})

test('the bar over words in a cell keeps off the column’s handle', async ({ doc, page }) => {
  await doc.open('x\n\ny\n\n| Name | Status |\n|---|---|\n| a | word |\n| c | other |\n')
  for (const words of ['Status', 'word', 'other']) {
    await page.getByText(words, { exact: true }).dblclick()
    const bar = page.locator('.md-bar')
    await expect(bar).toBeVisible()
    await doc.drawn()
    const [a, b] = [await bar.boundingBox(), await page.locator('.md-ch').boundingBox()]
    expect(a.y + a.height <= b.y || a.y >= b.y + b.height, words).toBe(true)
  }
})

test('a selection over a table is painted once', async ({ doc, page }) => {
  await doc.open('up\n\n| Name | Status |\n|---|---|\n| a | b |\n\nafter\n')
  const own = () => page.locator('.md-table').evaluate((e) => [e, ...e.querySelectorAll('td, th, .md-cell')]
    .map((x) => getComputedStyle(x, '::selection').backgroundColor))
  await doc.at('up')
  await doc.press('Mod+a')
  expect(new Set(await own())).toEqual(new Set(['rgba(0, 0, 0, 0)']))
})

test('Copy of a block of code and the button of a picture leave the keys in the cell', async ({ doc, page }) => {
  await doc.open(`${DOC}\n\`\`\`\ncode\n\`\`\`\n\n![a picture](https://x.example/a.png)\n`)
  await end(doc, 1, 0)
  await page.locator('.md-raw').first().hover()
  await page.getByRole('button', { name: 'Copy' }).click()
  expect(await doc.calls('copy')).toEqual([['code']])
  await isOn(doc, '1,0')
  await page.locator('#text .md-picture button').click()
  expect(await doc.calls('openLink')).toHaveLength(1)
  await isOn(doc, '1,0')
})
