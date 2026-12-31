// What is drawn in Live and Reading, inside a line and at its start.

import { expect, test } from '../../testkit/page/test.mjs'

const LONG = 'with words enough to go on over the end of a line of this width, once more and then again, and so on to a third line'
const URL = `https://example.com/${'a-very-long-address/'.repeat(8)}`

/** Where a line's words begin and end on the screen, and the top and the height of each line there is. */
const places = (doc) => doc.page.evaluate(async () => {
  const v = await globalThis.stand.view()
  const marks = '.md-hang, .md-line, .md-tail, .md-off'
  const of = (el) => {
    const range = document.createRange()
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (n) => (n.parentElement.closest(marks) ? 2 : 1))
    const all = []
    for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
      range.selectNodeContents(n)
      all.push(...[...range.getClientRects()].map((r) => [r.left, r.top, r.right, r.bottom]))
    }
    const { top, height } = el.getBoundingClientRect()
    return { line: el.textContent, top, height, words: all }
  }
  return [...v.contentDOM.querySelectorAll(':scope > .cm-line')].map(of).map(({ words, top, height }) => ({ words, top, height }))
})
const seen = (doc) => doc.page.locator('.md-seen:visible, .md-mark').allTextContents()
/** The middle of some words on the screen. */
const spot = (doc, words) => doc.page.evaluate(async (w) => {
  const v = await globalThis.stand.view()
  const at = v.state.doc.toString().indexOf(w)
  const [a, b] = [v.coordsAtPos(at, 1), v.coordsAtPos(at + w.length, -1)]
  return { x: (a.left + b.right) / 2, y: (a.top + a.bottom) / 2 }
}, words)
const boxes = (doc) => doc.page.getByRole('checkbox')

const LINES = [
  '# One', '## Two', '### Three', '#### Four', '###### Six ##', `## ${LONG}`, '## ', '- item', `- ${LONG}`, '- ',
  '  - nested', '    - deeper', '7. number',
  '123. number', '   1. in it', '- [ ] box', '- [x] ticked', `- [ ] ${LONG}`, `- [ ] ${URL}`, '  - [ ] nested box', '1. [ ] numbered box',
  '- first\n  second', '- first\n\n  later', '> quote', `> ${LONG}`, '>',
  '> > two', '> - item', '> - [ ] box', '> ## heading', '- ## heading', '- > quote',
  '- - two', 'Title\n===', '***', '- שלום', '- [ ] שלום', '## שלום', '> שלום', '1. שלום', '- ```\n  code\n  ```',
]

test('the words of a line do not move when its marks come', async ({ doc }) => {
  test.setTimeout(60_000)
  for (const line of LINES) {
    const text = `before\n\n${line}\n\nafter\n`
    // The caret begins at the top, away from the line.
    await doc.open(text)
    await doc.at('after')
    // What is measured is drawn already.
    await doc.parsed()
    const was = await places(doc)
    const [first, last] = [text.indexOf(line), text.indexOf(line) + line.length]
    for (const at of new Set([first, first + 1, last])) {
      await doc.page.evaluate(async (p) => (await globalThis.stand.view()).dispatch({ selection: { anchor: p } }), at)
      await doc.drawn()
      const now = await places(doc)
      await expect(doc.page.locator('.md-here')).not.toHaveCount(0)
      expect(now, `${line} at ${at - first}`).toEqual(was)
    }
  }
})

test('a heading’s mark has the size and weight of its text, and hangs beside it', async ({ doc, page }) => {
  await doc.open('# One\n\n### Three\n')
  for (const [words, size] of [['One', '27px'], ['Three', '16.5px']]) {
    await doc.at(words)
    const look = (e) => {
      const { fontSize, fontWeight, fontFamily, color } = getComputedStyle(e)
      return { fontSize, fontWeight, fontFamily, color }
    }
    const mark = page.locator('.md-seen')
    await expect(mark).toHaveCount(1)
    const [a, b] = [await mark.evaluate(look), await page.locator('.cm-line', { hasText: words }).evaluate(look)]
    expect(a.fontSize).toBe(size)
    expect({ ...a, color: '' }).toEqual({ ...b, color: '' })
    expect(a.color).not.toBe(b.color)
    const box = await mark.boundingBox()
    // Its right edge is where the words begin, and the caret stands there.
    const caret = await page.locator('.cm-cursor-primary').boundingBox()
    expect(Math.abs(box.x + box.width - caret.x)).toBeLessThanOrEqual(1.5)
  }
})

test('the marks of the caret’s line and piece show, and go when the caret or the keys go', async ({ doc, page }) => {
  await doc.open('# One\n\nsome **bold** and `code`\n\n- item\n')
  await doc.at('One')
  expect(await seen(doc)).toEqual(['# '])
  await doc.at('bold')
  expect(await seen(doc)).toEqual(['**', '**'])
  await doc.at('and')
  expect(await seen(doc)).toEqual([])
  await doc.at('item')
  expect(await seen(doc)).toEqual(['- '])
  // The find bar has the keys, and what is found may be a mark.
  await doc.press('Mod+f')
  await expect(page.getByRole('search')).toBeVisible()
  expect(await seen(doc)).toEqual(['- '])
  await doc.press('Escape')
  await page.getByRole('button', { name: 'Live' }).focus()
  await expect.poll(() => seen(doc)).toEqual([])
  await doc.body.focus()
  await expect.poll(() => seen(doc)).toEqual(['- '])
  await doc.press('Mod+a')
  await doc.drawn()
  expect(await seen(doc)).toEqual(['# ', '**', '**', '`', '`', '- '])
  // Reading has none, Source has no drawing at all.
  await doc.mode('Reading')
  expect(await seen(doc)).toEqual([])
  await doc.mode('Source')
  await expect(page.locator('[class*=md-]')).toHaveCount(0)
})

test('a caret that nobody placed touches nothing; the first key or click on it does', async ({ doc, page }) => {
  const caret = page.locator('#text > .cm-editor > .cm-scroller > .cm-cursorLayer > .cm-cursor')
  for (const text of ['# One\n\nwords\n', '---\na: 1\n---\n', '**bold** words\n', '- [ ] task\n']) {
    await doc.open(text)
    await doc.parsed()
    await expect(doc.body).toBeFocused()
    expect(await doc.caret()).toBe(0)
    await expect(page.locator('.md-here, .md-seen, .md-mark')).toHaveCount(0)
    // A key that does nothing by itself is none.
    await doc.press('Shift')
    await expect(page.locator('.md-here')).toHaveCount(0)
    // It would be a line alone in the margin.
    await expect(caret).toBeHidden()
    await doc.press('ArrowLeft')
    await expect(caret).toBeVisible()
    await expect(page.locator('.md-seen, .md-mark, .md-fence.md-here').first()).toBeVisible()
  }
  // An empty file shows where one types, Source where the caret is, and a text one comes into by Tab where the keys are.
  await doc.open('')
  await expect(caret).toBeVisible()
  await doc.open('# One\n\nwords\n')
  await doc.mode('Source')
  await expect(caret).toBeVisible()
  await doc.open('# One\n\nwords\n')
  await page.getByRole('button', { name: 'Outline' }).focus()
  await page.keyboard.press('Tab')
  await expect(doc.body).toBeFocused()
  await expect(caret).toBeVisible()
  await doc.open('# One\n\nwords\n')
  const box = await page.locator('.md-heading').boundingBox()
  await page.mouse.click(box.x + 69, box.y + box.height / 2)
  await doc.drawn()
  expect(await seen(doc)).toEqual(['# '])
  // A box is ticked, and that is all.
  await doc.open('- [ ] task\n')
  await boxes(doc).click()
  expect(await doc.text()).toBe('- [x] task\n')
  expect(await seen(doc)).toEqual([])
  // The edge of a line is the line's, also at the first click.
  await doc.open('**bold**\n')
  const bold = await page.locator('.md-bold').boundingBox()
  await page.mouse.click(bold.x + bold.width + 60, bold.y + 8)
  await doc.type('x')
  expect(await doc.text()).toBe('**bold**x\n')
})

test('a place that agentloft gives counts as one', async ({ doc }) => {
  await doc.open('# One\n\nwords\n', { line: 1 })
  expect(await seen(doc)).toEqual(['# '])
})

test('brackets that belong together have a box in code, and none in prose', async ({ doc, page }) => {
  await doc.open('see [a](b.md) (and)\n\n> [!NOTE] x\n\n```js\nf(1)\n```\n\n`g(2)`\n')
  const box = page.locator('.cm-matchingBracket, .cm-nonmatchingBracket')
  for (const mode of ['Live', 'Source']) {
    await doc.mode(mode)
    for (const prose of ['[a]', '(b.md', '(and', '[!NOTE']) {
      await doc.at(prose)
      await expect(box, `${mode} ${prose}`).toHaveCount(0)
    }
    for (const code of ['(1)', '(2)']) {
      await doc.at(code)
      await expect(box, `${mode} ${code}`).toHaveText(['(', ')'])
    }
  }
})

test.describe(() => {
  test.use({ viewport: { width: 360, height: 700 } })
  test('on a narrow page no mark is cut off', async ({ doc, page }) => {
    const text = '###### Six\n\n##### Five\n\n> > ###### In two\n\n> [!NOTE]\n> ###### In a box\n\n123456789. many\n\n- [ ] do\n\n## Two\n\nx\n'
    await doc.open(text)
    for (const words of ['Six', 'Five', 'In two', 'In a box', 'many', 'do', 'Two']) {
      await doc.at(words)
      for (const mark of await page.locator('.md-seen').all()) {
        const box = await mark.boundingBox()
        expect(box.x, words).toBeGreaterThanOrEqual(0)
      }
    }
    expect(await page.locator('.md-here .md-seen').evaluate((e) => getComputedStyle(e).fontSize)).toBe('20px')
  })
})

test('nothing is drawn anew while the mouse button is held', async ({ doc, page }) => {
  await doc.open('# One\n\nsome **bold** words\n\n- [ ] task\n\nlast\n')
  await doc.at('last')
  const was = await places(doc)
  const { x, y } = await spot(doc, 'bold')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await doc.drawn()
  expect(await seen(doc)).toEqual([])
  const task = await spot(doc, 'task')
  await page.mouse.move(task.x, task.y, { steps: 4 })
  await doc.drawn()
  expect(await seen(doc)).toEqual([])
  expect(await places(doc)).toEqual(was)
  expect(await doc.caret()).toHaveLength(2)
  await page.mouse.up()
  await doc.drawn()
  expect(await seen(doc)).toEqual(['**', '**', '- [ ] '])
})

test('a double click selects the word one sees under the mouse', async ({ doc, page }) => {
  const text = 'some **bold** words\n\nlast\n'
  await doc.open(text)
  await doc.at('last')
  const { x, y } = await page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const at = v.coordsAtPos(v.state.doc.toString().indexOf('bold'), 1)
    return { x: at.left + 3, y: (at.top + at.bottom) / 2 }
  })
  await page.mouse.dblclick(x, y)
  await doc.drawn()
  expect(await doc.caret()).toEqual([text.indexOf('bold'), text.indexOf('bold') + 4])
  await doc.type('x')
  expect(await doc.text()).toBe(text.replace('bold', 'x'))
})

const TASKS = '- [ ] one\n- [x] two\n  - [ ] three\n\nlast\n'

test('a box is ticked by a click, and the caret stays', async ({ doc }) => {
  await doc.open(TASKS)
  const caret = async () => expect(await doc.caret()).toBe(TASKS.indexOf('last'))
  await doc.at('last')
  await expect(boxes(doc)).toHaveCount(3)
  await expect(doc.page.getByRole('checkbox', { name: 'two' })).toBeChecked()
  await doc.page.getByRole('checkbox', { name: 'three' }).click()
  await expect(doc.page.getByRole('checkbox', { name: 'three' })).toBeChecked()
  expect(await doc.edited()).toBe(TASKS.replace('[ ] three', '[x] three'))
  await caret()
  await expect(doc.body).toBeFocused()
  await doc.page.getByRole('checkbox', { name: 'two' }).click()
  expect(await doc.edited()).toBe(TASKS.replace('[ ] three', '[x] three').replace('[x] two', '[ ] two'))
  // Each is a step of its own to undo.
  await doc.press('Mod+z')
  expect(await doc.text()).toBe(TASKS.replace('[ ] three', '[x] three'))
  await expect(doc.page.getByRole('checkbox', { name: 'two' })).toBeChecked()
})

test('on the caret’s line the box is its `- [ ]`, and a click there ticks it too', async ({ doc, page }) => {
  await doc.open(TASKS)
  await doc.at('one', { after: true })
  await expect(boxes(doc)).toHaveCount(2)
  const mark = page.locator('.md-tick')
  await expect(mark).toHaveText('- [ ] ')
  const was = await places(doc)
  await mark.click()
  await doc.drawn()
  await expect(mark).toHaveText('- [x] ')
  expect(await doc.edited()).toBe(TASKS.replace('[ ] one', '[x] one'))
  expect(await doc.caret()).toBe(TASKS.indexOf('one') + 3)
  expect(await places(doc)).toEqual(was)
  await mark.click()
  await doc.drawn()
  expect(await doc.edited()).toBe(TASKS)
})

test('a box is ticked by the keyboard: ⌘Enter on its line, or Space on the box', async ({ doc, page }) => {
  await doc.open(TASKS)
  await doc.at('one')
  await doc.press('Mod+Enter')
  expect(await doc.edited()).toBe(TASKS.replace('[ ] one', '[x] one'))
  await doc.press('Mod+Enter')
  expect(await doc.edited()).toBe(TASKS)
  // Several lines: all are ticked, and then none.
  await doc.at('one\n- [x] two\n  - [ ] three', { select: true })
  await doc.press('Mod+Enter')
  expect(await doc.edited()).toBe(TASKS.replaceAll('[ ]', '[x]'))
  await doc.press('Mod+Enter')
  expect(await doc.edited()).toBe(TASKS.replaceAll('[x]', '[ ]'))
  await doc.at('last')
  const box = page.getByRole('checkbox', { name: 'three' })
  await box.focus()
  await page.keyboard.press('Space')
  await expect(box).toBeChecked()
  await expect(box).toBeFocused()
  await page.keyboard.press('Space')
  await expect(box).not.toBeChecked()
  // Elsewhere the key is what it was: a new line below.
  await doc.at('last')
  const before = await doc.text()
  await doc.press('Mod+Enter')
  expect(await doc.text()).toBe(`${before}\n`)
})

test('⌘Enter ticks the boxes of the lines that are selected, all of them and no other', async ({ doc, page }) => {
  await doc.open('- [ ] one\n- [x] two\n- [ ] three\n')
  // A triple click selects up to the start of the next line.
  await page.getByText('two').click({ clickCount: 3 })
  await doc.press('Mod+Enter')
  expect(await doc.text()).toBe('- [ ] one\n- [ ] two\n- [ ] three\n')
  // Further down than the parser has come by itself.
  const many = Array.from({ length: 20_000 }, (_, i) => `- [ ] task number ${i}\n`).join('')
  await doc.open(many)
  await doc.at('task')
  await doc.press('Mod+a', 'Mod+Enter')
  expect(await doc.text()).toBe(many.replaceAll('[ ]', '[x]'))
})

test('a box is ticked in Reading too, by a click and by Space, and nothing else changes there', async ({ doc, page }) => {
  await doc.open(TASKS)
  await doc.at('last')
  await doc.mode('Reading')
  await page.getByRole('checkbox', { name: 'three' }).click()
  const one = TASKS.replace('[ ] three', '[x] three')
  expect(await doc.edited()).toBe(one)
  await expect(page.getByRole('checkbox', { name: 'three' })).toBeChecked()
  const box = page.getByRole('checkbox', { name: 'one' })
  await box.focus()
  await page.keyboard.press('Space')
  await expect(box).toBeChecked()
  await expect(box).toBeFocused()
  const two = one.replace('[ ] one', '[x] one')
  expect(await doc.edited()).toBe(two)
  expect(await doc.caret()).toBe(TASKS.indexOf('last'))
  // The words of a task are only read, and the keys do what they do in Reading: nothing.
  await page.getByText('two').click()
  await doc.type('no')
  await doc.press('Mod+Enter', 'Mod+z', 'Backspace', 'Enter')
  expect(await doc.text()).toBe(two)
  expect(await doc.calls('edited')).toHaveLength(2)
  // Each tick is a step to undo where one types.
  await doc.mode('Live')
  await doc.press('Mod+z')
  expect(await doc.text()).toBe(one)
})

test('no box of a read-only file is ticked, in any mode', async ({ doc, page }) => {
  await doc.open(TASKS, { readOnly: true })
  await doc.at('one')
  await expect(page.locator('.md-seen')).toHaveText('- [ ] ')
  await page.locator('.md-seen').click()
  await doc.press('Mod+Enter')
  await doc.at('last')
  for (const mode of ['Live', 'Reading']) {
    await doc.mode(mode)
    await expect(boxes(doc)).toHaveCount(3)
    for (const box of await boxes(doc).all()) {
      await expect(box).toBeDisabled()
      await box.click({ force: true })
    }
  }
  expect(await doc.text()).toBe(TASKS)
  expect(await doc.calls('edited')).toEqual([])
})

test('only what is on the screen is drawn, also after scrolling', async ({ doc, page }) => {
  await doc.open(Array.from({ length: 10_000 }, (_, i) => (i % 5 ? `- [ ] task ${i} **b**` : `## Part ${i}`)).join('\n'))
  const count = () => page.locator('.cm-line[class*=md-]').count()
  expect(await count()).toBeGreaterThan(20)
  expect(await count()).toBeLessThan(200)
  await doc.scrollTo(100_000)
  await expect.poll(() => page.locator('.md-heading').count()).toBeGreaterThan(5)
  expect(await count()).toBeLessThan(200)
  await expect(boxes(doc).first()).toBeAttached()
})

test('the caret walks through every line, and types where it stands', async ({ doc }) => {
  const text = '# One\n\n- item\n- [ ] box\n  - nested\n\n> quote\n> more\n\n1. number\n\n***\n\n- שלום\n\nlast'
  await doc.open(text)
  await doc.at('One', { after: true })
  const line = () => doc.page.evaluate(async () => {
    const { state } = await globalThis.stand.view()
    return state.doc.lineAt(state.selection.main.head).number
  })
  const count = text.split('\n').length
  for (let n = 1; n < count; n++) {
    expect(await line()).toBe(n)
    await doc.press('ArrowDown')
    await doc.drawn()
  }
  for (let n = count; n > 1; n--) {
    expect(await line()).toBe(n)
    await doc.press('ArrowUp')
    await doc.drawn()
  }
  // To the left out of a line's words: through its marks, a character at a time, to the line above.
  await doc.at('box')
  const at = text.indexOf('box')
  for (let k = 1; k <= 7; k++) {
    await doc.press('ArrowLeft')
    expect(await doc.caret()).toBe(at - k)
  }
})

test('what is typed becomes a heading, a list and a box as it is typed', async ({ doc, page }) => {
  await doc.open('')
  await doc.type('## Two')
  await expect(page.locator('.md-h2')).toHaveCount(1)
  await doc.press('Enter')
  await doc.type('- [ ] a')
  await doc.press('Enter')
  await doc.type('b **c** d')
  expect(await doc.text()).toBe('## Two\n- [ ] a\n- [ ] b **c** d')
  await expect(boxes(doc)).toHaveCount(1)
  expect(await seen(doc)).toEqual(['- [ ] '])
})

test('what is typed over a selection replaces it and adds nothing, from the marks of a line on', async ({ doc }) => {
  for (const [line, left] of [['## Two', 'x'], ['- [ ] do', 'x'], ['> said', 'x'], ['12. go', 'x']]) {
    await doc.open(`one\n\n${line}\n\nlast\n`)
    await doc.at(line, { select: true })
    await doc.type(left)
    expect(await doc.text(), line).toBe(`one\n\n${left}\n\nlast\n`)
  }
})

test('a click beside a mark puts the caret where one clicked', async ({ doc, page }) => {
  const text = '## Heading\n\n- [ ] some **bold** words\n\nשלום **עולם** שוב\n\nlast\n'
  await doc.open(text)
  for (const words of ['Heading', 'some', 'words', 'last', 'שוב']) {
    await doc.at('last')
    const { x, y } = await spot(doc, words)
    await page.mouse.click(x, y)
    await doc.drawn()
    const at = await doc.caret()
    expect(at, words).toBeGreaterThanOrEqual(text.indexOf(words))
    expect(at, words).toBeLessThanOrEqual(text.indexOf(words) + words.length)
  }
})
