// Code, callouts, the properties at the top, folding and the outline.

import { expect, test } from '../../testkit/page/test.mjs'

const TEXT = `---
status: in progress
owner: Mara
tags:
  - a
---
# One

A line before.

\`\`\`ts
const a = 1

for (;;) {}
\`\`\`

> [!WARNING] Not on a *Friday*
> The night job reads it.
>
> \`\`\`
> code in it
> \`\`\`
> - [ ] a task

> [!NOTE]
> Without a title.

- a list
  ~~~js
  let b
  ~~~

    four spaces

Two
===

Words of two.

### Three

Words of three.

## Four

last
`
/** The properties are drawn in place of theirs (`properties.mjs`). */
const BODY = TEXT.indexOf('# One')
/** The top and the height of each line there is. */
const lines = (doc) => doc.body.evaluate((e) => [...e.querySelectorAll(':scope > .cm-line')].map((l) => {
  const { top, height } = l.getBoundingClientRect()
  return [top, height]
}))
const put = async (doc, pos) => {
  await doc.page.evaluate(async (p) => (await globalThis.stand.view()).dispatch({ selection: { anchor: p } }), pos)
  await doc.drawn()
}
const caretLine = (doc) => doc.page.evaluate(async () => {
  const { state } = await globalThis.stand.view()
  return state.doc.lineAt(state.selection.main.head).number
})
/** Where the caret is on the screen. */
const caretTop = (doc) => doc.page.evaluate(async () => {
  const v = await globalThis.stand.view()
  return v.coordsAtPos(v.state.selection.main.head)?.top ?? null
})
const shown = (doc) => doc.page.locator('.md-fence.md-here .md-line').allTextContents()
const corner = (doc, line) => doc.page.locator('.md-raw-top', { hasText: line }).getByRole('button', { name: 'Copy' })
const tall = { viewport: { width: 1000, height: 1500 } }

test.describe(() => {
  test.use(tall)

  test('nothing moves when the caret goes into a block and its fences show', async ({ doc }) => {
    await doc.open(TEXT)
    await doc.at('last')
    const was = await lines(doc)
    expect(was).toHaveLength(TEXT.slice(BODY).split('\n').length)
    expect(await shown(doc)).toEqual([])
    for (let at = BODY; at < TEXT.length; at = TEXT.indexOf('\n', at) + 1) {
      await put(doc, at)
      expect(await lines(doc), TEXT.slice(at, at + 20)).toEqual(was)
      if (TEXT.indexOf('\n', at) < 0) break
    }
    await doc.at('const a')
    expect(await shown(doc)).toEqual(['```ts', '```'])
    await doc.at('code in it')
    expect(await shown(doc)).toEqual(['```', '```'])
    await doc.at('night job')
    expect(await shown(doc)).toEqual([])
  })

  test('the caret goes through every line of every block, up and down', async ({ doc }) => {
    await doc.open(TEXT)
    await doc.at('# One')
    const count = TEXT.split('\n').length
    const first = await caretLine(doc)
    for (let n = first; n < count; n++) {
      expect(await caretLine(doc)).toBe(n)
      await doc.press('ArrowDown')
      await doc.drawn()
    }
    for (let n = count; n > first; n--) {
      expect(await caretLine(doc)).toBe(n)
      await doc.press('ArrowUp')
      await doc.drawn()
    }
  })

  test('an edit in the middle of a block changes its text and nothing around it', async ({ doc, page }) => {
    await doc.open(TEXT)
    let text = TEXT
    for (const words of ['Mara', 'const a', 'Friday', 'night', 'code in it', 'let b', 'four']) {
      await doc.at(words)
      const was = await lines(doc)
      await doc.type('x')
      text = text.replace(words, `x${words}`)
      expect(await doc.text()).toBe(text)
      await doc.drawn()
      expect(await lines(doc), words).toEqual(was)
    }
    // A line more in the middle of the code is a line of the code.
    await doc.at('xconst a', { after: true })
    await doc.press('Enter')
    await doc.type('more')
    await expect(page.locator('.md-raw', { hasText: 'more' })).toHaveCount(1)
  })
})

test('a block of code begins with its fence and ends with the next one, as they are typed', async ({ doc, page }) => {
  await doc.open('a\n\nb\n\n## Heading\n')
  await doc.at('b')
  await doc.type('```js\n')
  await doc.drawn()
  // All below is in it, and one sees why.
  await expect(page.locator('.md-heading')).toHaveCount(0)
  await doc.at('a')
  expect(await shown(doc)).toEqual(['```js'])
  await doc.at('b', { after: true })
  await doc.type('\n```')
  await doc.drawn()
  await expect(page.locator('.md-heading')).toHaveCount(1)
  await doc.at('a')
  expect(await shown(doc)).toEqual([])
  // The fence taken away again.
  await doc.at('```js', { select: true })
  await doc.press('Delete')
  await doc.drawn()
  await doc.at('a')
  expect(await shown(doc)).toEqual(['```'])
  expect(await doc.text()).toBe('a\n\n\nb\n```\n\n## Heading\n')
})

test('Copy takes the code, and shows while the mouse is on the block or the caret in it', async ({ doc, page }) => {
  await doc.open(TEXT)
  await doc.at('A line')
  const one = corner(doc, 'ts')
  await expect(one).toHaveCSS('opacity', '0')
  await page.getByText('for (;;) {}').hover()
  await expect(one).toHaveCSS('opacity', '1')
  await page.locator('.md-heading').first().hover()
  await expect(one).toHaveCSS('opacity', '0')
  await page.getByText('for (;;) {}').hover()
  await one.click()
  await expect(one).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  expect(await doc.calls('copy')).toEqual([['const a = 1\n\nfor (;;) {}']])
  await expect(doc.body).toBeFocused()
  expect(await doc.caret()).toBe(TEXT.indexOf('A line'))
  await expect(one).toHaveCount(1)
  await doc.at('code in it')
  await expect(page.locator('.md-callout.md-raw-top').getByRole('button')).toHaveCSS('opacity', '1')
  await page.locator('.md-callout.md-raw-top').getByRole('button').click()
  // By the keyboard, in Reading.
  await doc.mode('Reading')
  await one.focus()
  await expect(one).toHaveCSS('opacity', '1')
  await page.keyboard.press('Enter')
  expect((await doc.calls('copy')).slice(1)).toEqual([['code in it'], ['const a = 1\n\nfor (;;) {}']])
  expect(await doc.text()).toBe(TEXT)
})

test('code has the colours of its language, and none without one', async ({ doc, page }) => {
  await doc.open('a\n\n```ts\nconst a = 1\n```\n\n```\nplain\n```\n\n```nobody\nknows\n```\n\n    four\n')
  const color = (words) => page.getByText(words, { exact: true }).last().evaluate((e) => getComputedStyle(e).color)
  const base = await page.locator('.md-raw').first().evaluate((e) => getComputedStyle(e).color)
  await expect.poll(() => color('const')).not.toBe(base)
  for (const words of ['plain', 'knows', 'four']) expect(await color(words), words).toBe(base)
})

test('what is not copied is said so', async ({ doc, page }) => {
  await doc.open('```\na\n```\n', { refuses: { copy: 'failed' } })
  await page.getByRole('button', { name: 'Copy' }).click()
  await expect(page.getByRole('button', { name: 'Not copied' })).toBeVisible()
})

test('a callout has its title or its name, and its kind in the text beside the caret', async ({ doc, page }) => {
  await doc.open(TEXT)
  const [warning, note] = [page.locator('.md-callout-top.md-warning'), page.locator('.md-callout-top.md-note')]
  await expect(warning.locator('.md-title')).toHaveText('Not on a *Friday*')
  await expect(note.locator('.md-named')).toHaveAttribute('data-name', 'Note')
  const { x, y, width, height } = await note.boundingBox()
  await page.mouse.click(x + 90, y + height / 2)
  // Beside the name, and not among the letters that it stands for.
  expect(await doc.caret()).toBe(TEXT.indexOf('[!NOTE]') + 7)
  await expect(note.locator('.md-mark')).toHaveText('[!NOTE]')
  await doc.type(' Now it has')
  await doc.at('last')
  await expect(note.locator('.md-title')).toHaveText('Now it has')
  expect(await doc.text()).toBe(TEXT.replace('[!NOTE]', '[!NOTE] Now it has'))
  expect(width).toBeGreaterThan(400)
})

// ── What the parser finds late ──

const PART = (i) => `## Part ${i}\n\nSome words of part ${i}.\n\n\`\`\`ts\nconst n = ${i}\n\`\`\`\n\n> [!NOTE]\n> Said ${i}.\n`
const LONG = Array.from({ length: 1000 }, (_, i) => PART(i)).join('\n')
/** The parser has come to the end of the text. */
const parsed = (doc) => expect.poll(() => doc.page.evaluate(async () => {
  const { syntaxTree } = (await import('/sdk/1/editor.js')).language
  const { state } = await globalThis.stand.view()
  return state.doc.length - syntaxTree(state).length
}), { timeout: 15_000 }).toBe(0)

test('the caret’s line stays on its place when the parser comes to the text around it', async ({ doc, page }) => {
  await doc.open(LONG)
  // At once, before the parser is there: the text is not drawn yet.
  const was = await page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const { language, view } = await import('/sdk/1/editor.js')
    const at = v.state.doc.toString().indexOf('Some words of part 900')
    v.dispatch({ selection: { anchor: at }, effects: view.EditorView.scrollIntoView(at, { y: 'center' }) })
    await globalThis.stand.drawn()
    const drawn = v.contentDOM.querySelectorAll('.md-heading').length
    return { read: language.syntaxTree(v.state).length, at, top: v.coordsAtPos(at).top, drawn }
  })
  expect(was.read).toBeLessThan(was.at)
  expect(was.drawn).toBe(0)
  await parsed(doc)
  await doc.drawn()
  expect(await page.locator('.md-heading').count()).toBeGreaterThan(1)
  expect(Math.abs(await caretTop(doc) - was.top)).toBeLessThanOrEqual(1)
})

test('without the caret in sight the first line of the screen stays', async ({ doc, page }) => {
  await doc.open(LONG)
  const top = async () => page.evaluate(async () => {
    const v = await globalThis.stand.view()
    return v.coordsAtPos(v.state.doc.toString().indexOf('Some words of part 800')).top
  })
  await page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const { EditorView } = (await import('/sdk/1/editor.js')).view
    v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.toString().indexOf('Some words of part 800'), { y: 'start' }) })
    await globalThis.stand.drawn()
  })
  const was = await top()
  await expect(page.locator('.md-heading')).toHaveCount(0)
  await parsed(doc)
  await doc.drawn()
  expect(await page.locator('.md-heading').count()).toBeGreaterThan(1)
  expect(Math.abs(await top() - was)).toBeLessThanOrEqual(1)
})

test('a file that opens at a line stays there', async ({ doc }) => {
  await doc.open(LONG, { line: 9003 })
  await parsed(doc)
  await doc.drawn()
  expect(await caretLine(doc)).toBe(9003)
  // A third of the way down, where the editor puts it.
  const { y, height } = await doc.scroller.boundingBox()
  expect(Math.abs(await caretTop(doc) - y - height / 3)).toBeLessThanOrEqual(4)
})

// ── Folding ──

const fold = (doc, words) => doc.page.locator('.md-heading', { hasText: words }).getByRole('button', { name: 'Fold this part' })
const FOLDED = '# One\n\none\n\n## Two\n\ntwo\n\n### Three\n\nthree\n\n## Four\n\nfour\n\n# Five\n\nfive\n'
const visible = async (doc) => (await doc.body.locator(':scope > .cm-line').allTextContents()).map((t) => t.trim()).filter(Boolean)

test('a heading folds what is under it, up to the next one of its level', async ({ doc, page }) => {
  await doc.open(FOLDED)
  await doc.at('five')
  await expect(fold(doc, 'Two')).toHaveCSS('opacity', '0')
  await fold(doc, 'Two').locator('..').hover()
  await expect(fold(doc, 'Two')).toHaveCSS('opacity', '1')
  await expect(fold(doc, 'Two')).toHaveAttribute('aria-expanded', 'true')
  const was = await fold(doc, 'Two').boundingBox()
  await fold(doc, 'Two').click()
  expect(await visible(doc)).toEqual(['# One', 'one', '## Two…', '## Four', 'four', '# Five', 'five'])
  await expect(fold(doc, 'Two')).toHaveAttribute('aria-expanded', 'false')
  expect(await fold(doc, 'Two').boundingBox()).toEqual(was)
  await expect(doc.body).toBeFocused()
  // One in another, and each is as it was when the outer one is shown again.
  await fold(doc, 'One').click()
  expect(await visible(doc)).toEqual(['# One…', '# Five', 'five'])
  await page.getByRole('button', { name: 'Show this part' }).click()
  expect(await visible(doc)).toEqual(['# One', 'one', '## Two…', '## Four', 'four', '# Five', 'five'])
  await fold(doc, 'Two').click()
  expect(await visible(doc)).toHaveLength(10)
  // The last part, to the end of the text.
  await doc.at('one')
  await fold(doc, 'Five').click()
  expect((await visible(doc)).at(-1)).toBe('# Five…')
  expect(await doc.text()).toBe(FOLDED)
  expect(await doc.calls('edited')).toEqual([])
})

test('a heading with nothing under it has nothing to fold', async ({ doc }) => {
  await doc.open('# One\n\n# Two\n\n## Three\n\na\n\n## Four\n')
  await doc.at('a')
  for (const [words, n] of [['One', 0], ['Two', 1], ['Three', 1], ['Four', 0]]) await expect(fold(doc, words)).toHaveCount(n)
})

test('folding by the keyboard: the part of the caret, which goes to its heading', async ({ doc, page }) => {
  const keys = process.platform === 'darwin' ? 'Meta+Alt' : 'Control+Shift'
  const [close, open] = [`${keys}+BracketLeft`, `${keys}+BracketRight`]
  await doc.open(FOLDED)
  await doc.at('three')
  await page.keyboard.press(close)
  expect(await visible(doc)).not.toContain('three')
  expect(await doc.caret()).toBe(FOLDED.indexOf('Three') + 5)
  await page.keyboard.press(open)
  expect(await visible(doc)).toContain('three')
  // Where there is no caret Tab goes to the button.
  await doc.mode('Reading')
  await fold(doc, 'Two').focus()
  await page.keyboard.press('Enter')
  expect(await visible(doc)).not.toContain('two')
  await expect(fold(doc, 'Two')).toBeFocused()
})

test('who types in a folded part, finds something in it or goes to a line of it sees it', async ({ doc, page }) => {
  await doc.open(FOLDED)
  const two = () => page.evaluate(() => [...document.querySelectorAll('.cm-line')].some((e) => e.textContent === 'two'))
  const folds = async () => {
    await doc.at('five')
    if (await two()) await fold(doc, 'Two').click()
    expect(await two()).toBe(false)
  }
  await folds()
  await doc.press('Mod+f')
  await doc.type('three')
  await doc.press('Enter')
  expect(await two()).toBe(true)
  await doc.press('Escape')
  await folds()
  // On the heading itself one types, and it stays folded; a new line after it is seen.
  await doc.at('Two', { after: true })
  await doc.type(' more')
  expect(await two()).toBe(false)
  await doc.press('Enter')
  expect(await two()).toBe(true)
  await doc.type('x')
  expect(await doc.text()).toBe(FOLDED.replace('## Two', '## Two more\nx'))
  await doc.press('Mod+z', 'Mod+z')
  await folds()
  // Past its end by the arrow, and there one types.
  await doc.at('## Two', { after: true })
  await doc.press('End', 'ArrowRight')
  await doc.type('y')
  expect(await two()).toBe(true)
  await doc.press('Mod+z')
  await folds()
  // It is no heading any more.
  await doc.at('## Two')
  await doc.press('Delete', 'Delete')
  expect(await two()).toBe(true)
})

test('the arrow of a folded heading turns at once and stays, also beside the marks', async ({ doc, page }) => {
  for (const words of ['five', 'three', 'Two']) {
    await doc.open(FOLDED)
    await doc.at(words)
    if (words === 'Two') await doc.press(process.platform === 'darwin' ? 'Meta+Alt+[' : 'Control+Shift+[')
    else await fold(doc, 'Two').click()
    await page.mouse.move(700, 650)
    const arrow = fold(doc, 'Two')
    await expect(arrow).toHaveAttribute('aria-expanded', 'false')
    await expect(arrow).toHaveCSS('opacity', '1')
    const box = await arrow.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    for (const mark of await page.locator('.md-heading .md-seen').all()) {
      expect(box.x + box.width).toBeLessThanOrEqual((await mark.boundingBox()).x + 1)
    }
    await arrow.click()
    await expect(arrow).toHaveAttribute('aria-expanded', 'true')
  }
})

test('a fence has room in its box, and is upright in a callout', async ({ doc, page }) => {
  await doc.open('x\n\n```ts\nconst a = 1\n```\n\n> [!NOTE]\n> ```js\n> let b\n> ```\n')
  for (const code of ['const', 'let b']) {
    await doc.at(code)
    const at = await page.locator('.md-fence.md-here .md-line').evaluateAll((all) => all.map((e) => {
      const [line, words] = [e.closest('.cm-line').getBoundingClientRect(), e.getBoundingClientRect()]
      const slanted = [e, ...e.querySelectorAll('*')].some((x) => getComputedStyle(x).fontStyle !== 'normal')
      return { over: words.top - line.top, under: line.bottom - words.bottom, slanted }
    }))
    expect(at).toHaveLength(2)
    expect(at[0].over).toBeGreaterThanOrEqual(6)
    expect(at[1].under).toBeGreaterThanOrEqual(6)
    expect(at.map((x) => x.slanted)).toEqual([false, false])
  }
})

test('Source: the properties are plain, and the kind of a callout is no link', async ({ doc, page }) => {
  await doc.open('---\na: \'[x](y)\'\nb: 2\n---\n\n# Head\n\n> [!WARNING] w\n> [l](m.md)\n')
  await doc.mode('Source')
  await doc.parsed()
  const looks = (words) => page.locator('.cm-line', { hasText: words }).evaluate((e) => [...e.querySelectorAll('span')].map((s) => {
    const { fontWeight, textDecorationLine } = getComputedStyle(s)
    return `${fontWeight} ${textDecorationLine}`
  }))
  for (const words of ['a:', 'b: 2']) expect(new Set(await looks(words))).not.toContain('700 none')
  expect((await looks('a:')).join()).not.toContain('underline')
  expect((await looks('[!WARNING]')).join()).not.toContain('underline')
  expect((await looks('Head')).join()).toContain('700')
  expect((await looks('[l]')).join()).toContain('underline')
})

test('what is folded stays so in Source and back, and when another program writes in it', async ({ doc }) => {
  await doc.open(FOLDED)
  await doc.at('five')
  await fold(doc, 'Two').click()
  await doc.mode('Source')
  expect(await visible(doc)).toContain('two')
  await doc.mode('Live')
  expect(await visible(doc)).not.toContain('two')
  await doc.disk(FOLDED.replace('two\n', 'two\n\n#### New\n\nnew\n').replace('# One', 'zero\n\n# One'))
  await doc.drawn()
  expect(await visible(doc)).toEqual(['zero', '# One', 'one', '## Two…', '## Four', 'four', '# Five', 'five'])
  // Its part ends earlier now.
  await doc.disk(FOLDED.replace('### Three', '## Three'))
  await doc.drawn()
  expect(await visible(doc)).toEqual(['# One', 'one', '## Two…', '## Three', 'three', '## Four', 'four', '# Five', 'five'])
})

/** Folds Two and leaves the caret away from it. */
const foldTwo = async (doc, text = FOLDED) => {
  await doc.open(text)
  await doc.at('five')
  await fold(doc, 'Two').click()
  expect(await visible(doc)).toContain('## Two…')
}
const folded = ['# One', 'one', '## Two…', '## Four', 'four', '# Five', 'five']

test('nothing that is folded is deleted with the words of its heading', async ({ doc, page }) => {
  const mac = process.platform === 'darwin'
  const cases = [
    ['Two', mac ? ['Control+k'] : [], '## '],
    ['Two', mac ? ['Meta+Delete'] : ['Control+Shift+Delete'], '## '],
    ['Two', mac ? ['End', 'Meta+Backspace'] : [], ''],
    ['Two', ['Home', 'Shift+End', 'x'], 'x'],
    ['Two', ['End', 'Shift+Home', 'Backspace'], ''],
  ]
  for (const [words, keys, left] of cases) {
    if (keys.length === 0) continue
    await foldTwo(doc)
    await doc.at(words)
    for (const k of keys) await page.keyboard.press(k)
    const now = await doc.text()
    expect(now, keys.join(' ')).toBe(FOLDED.replace('## Two', left))
  }
  // Three clicks take the heading's line alone.
  await foldTwo(doc)
  await page.getByText('Two').click({ clickCount: 3 })
  await doc.type('New')
  expect(await doc.text()).toBe(FOLDED.replace('## Two', 'New'))
  // The line deleted by its key: what was under it is seen.
  await foldTwo(doc)
  await doc.at('Two')
  await page.keyboard.press('ControlOrMeta+Shift+k')
  expect(await doc.text()).toContain('\ntwo\n\n### Three\n\nthree\n')
  expect(await visible(doc)).toContain('two')
  // Who selects over the `…` to the next line takes all of it, as one sees.
  await foldTwo(doc)
  await doc.at('## Two')
  await page.keyboard.press('Shift+ArrowDown')
  await page.keyboard.press('Backspace')
  expect(await doc.text()).toBe('# One\n\none\n\n## Four\n\nfour\n\n# Five\n\nfive\n')
})

test('the end of a folded heading is the end of its words, and the arrow goes on to the next line', async ({ doc, page }) => {
  const end = FOLDED.indexOf('## Two') + 6
  await foldTwo(doc)
  await doc.at('Two')
  for (let i = 0; i < 2; i++) {
    await doc.press('End')
    expect(await doc.caret()).toBe(end)
  }
  await doc.press('ArrowRight')
  expect(await doc.caret()).toBe(FOLDED.indexOf('## Four'))
  await doc.press('ArrowLeft')
  expect(await doc.caret()).toBe(end)
  await doc.press('Shift+ArrowRight')
  expect(await doc.caret()).toEqual([end, FOLDED.indexOf('## Four')])
  await doc.at('five')
  const { y, height } = await page.locator('.md-heading', { hasText: 'Two' }).boundingBox()
  await page.mouse.click(700, y + height - 12)
  expect(await doc.caret()).toBe(end)
  expect(await visible(doc)).toEqual(folded)
  await doc.type(' more')
  expect(await doc.text()).toBe(FOLDED.replace('## Two', '## Two more'))
  expect(await visible(doc)).toContain('## Two more…')
  // The keys mean the part that one sees, and not one that is hidden in it.
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+BracketRight' : 'Control+Shift+BracketRight')
  expect(await visible(doc)).toContain('three')
  // Nothing is seen below the last part, so the arrow goes into it, which shows it.
  await fold(doc, 'Five').click()
  await doc.at('Five')
  await doc.press('End', 'ArrowRight')
  await doc.type('!')
  expect(await doc.text()).toContain('# Five\n!\nfive')
  expect(await visible(doc)).toContain('five')
})

test('one folded part in another: the outer one is what one sees, whichever was folded first', async ({ doc, page }) => {
  const mac = process.platform === 'darwin'
  const both = async () => {
    await doc.open(FOLDED)
    await doc.at('five')
    await fold(doc, 'Three').click()
    await fold(doc, 'Two').click()
    expect(await visible(doc)).toEqual(folded)
  }
  for (const key of mac ? ['Control+k', 'Meta+Delete'] : ['Control+Shift+Delete']) {
    await both()
    await doc.at('Two')
    await page.keyboard.press(key)
    expect(await doc.text(), key).toBe(FOLDED.replace('## Two', '## '))
    // At the end of its words there is nothing to delete: the part is shown, and the one in it stays folded.
    await both()
    await doc.at('## Two', { after: true })
    await page.keyboard.press(key)
    expect(await doc.text(), key).toBe(FOLDED)
    expect(await visible(doc)).toEqual(['# One', 'one', '## Two', 'two', '### Three…', '## Four', 'four', '# Five', 'five'])
  }
  await both()
  await doc.at('Two')
  await doc.press('End')
  expect(await doc.caret()).toBe(FOLDED.indexOf('## Two') + 6)
  expect(await visible(doc)).toEqual(folded)
  await doc.at('five')
  const { y, height } = await page.locator('.md-heading', { hasText: 'Two' }).boundingBox()
  await page.mouse.click(700, y + height - 12)
  expect(await doc.caret()).toBe(FOLDED.indexOf('## Two') + 6)
  expect(await visible(doc)).toEqual(folded)
})

test('all of the text is selected with its last part, also when that is folded', async ({ doc, page }) => {
  const all = [0, FOLDED.length]
  const mac = process.platform === 'darwin'
  const toEnd = mac ? 'Meta+Shift+ArrowDown' : 'Control+Shift+End'
  const last = async (words) => {
    await doc.open(FOLDED)
    await doc.at('one')
    await fold(doc, 'Five').click()
    await doc.at(words)
  }
  // From any place, the last heading itself too.
  for (const words of ['one', '# Five', 'Five']) {
    await last(words)
    await doc.press('Mod+a')
    expect(await doc.caret(), words).toEqual(all)
    expect(await visible(doc)).toContain('# Five…')
    await last(words)
    await page.keyboard.press(toEnd)
    expect(await doc.caret(), words).toEqual([FOLDED.indexOf(words), FOLDED.length])
  }
  await last('one')
  await doc.press('Mod+a', 'Backspace')
  expect(await doc.text()).toBe('')
  // By the mouse from above, down over its end.
  await last('one')
  const from = await page.getByText('four', { exact: true }).boundingBox()
  const to = await page.locator('.md-more').boundingBox()
  await page.mouse.move(from.x + 1, from.y + 8)
  await page.mouse.down()
  await page.mouse.move(to.x + 60, to.y + to.height / 2, { steps: 5 })
  await page.mouse.up()
  expect(await doc.caret()).toEqual([FOLDED.indexOf('four'), FOLDED.length])
  // To the end of the line is no more than its words.
  await last('Five')
  await doc.press('Shift+End')
  expect(await doc.caret()).toEqual([FOLDED.indexOf('Five'), FOLDED.indexOf('Five') + 4])
})

test('a part that another program takes away does not fold the next one', async ({ doc }) => {
  await foldTwo(doc)
  await doc.disk('# One\n\none\n\n## Four\n\nfour\n\n# Five\n\nfive\n')
  await doc.drawn()
  expect(await visible(doc)).toEqual(['# One', 'one', '## Four', 'four', '# Five', 'five'])
})

// ── The outline ──

const opener = (doc) => doc.page.getByRole('button', { name: 'Outline' })
const menu = (doc) => doc.page.getByRole('menu', { name: 'Outline' })
const marked = (doc) => menu(doc).locator('[aria-current=true]')

test('the outline goes to a heading by the keyboard, and marks the one in sight', async ({ doc, page }) => {
  await doc.open(LONG.replace('## Part 0\n', '# The *plan*\n\n## Part 0\n'))
  await opener(doc).focus()
  await page.keyboard.press('Enter')
  await expect(menu(doc)).toBeVisible()
  await expect(menu(doc).getByRole('menuitem')).toHaveCount(1001)
  await expect(marked(doc)).toHaveText('The plan')
  await expect(marked(doc)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(menu(doc).getByRole('menuitem', { name: 'Part 999' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(menu(doc)).toBeHidden()
  await expect(doc.body).toBeFocused()
  await doc.drawn()
  expect(await doc.caret()).toBe((await doc.text()).indexOf('Part 3\n'))
  // Below the switch.
  const heading = await page.locator('.md-heading.md-here').boundingBox()
  const tools = await page.locator('#tools').boundingBox()
  expect(heading.y).toBeGreaterThanOrEqual(tools.y + tools.height - 20)
  expect(heading.y).toBeLessThan(120)
  await opener(doc).focus()
  await page.keyboard.press('Enter')
  await expect(marked(doc)).toHaveText('Part 3')
  // Esc closes it, and the keys are where they were.
  await page.keyboard.press('Escape')
  await expect(menu(doc)).toBeHidden()
  await expect(opener(doc)).toBeFocused()
  // One reads on, and the caret stays behind.
  await doc.scrollTo(20_000)
  await opener(doc).click()
  const first = await page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const all = [...v.contentDOM.querySelectorAll('.md-heading')]
    return all.findLast((h) => h.getBoundingClientRect().top < 60)?.textContent ?? null
  })
  await expect(marked(doc)).toHaveCount(1)
  if (first !== null) expect(first).toContain(await marked(doc).textContent())
  await page.mouse.click(300, 400)
  await expect(menu(doc)).toBeHidden()
})

test('the outline goes into a folded part, and stands still for Reading; Source has none', async ({ doc, page }) => {
  await doc.open(FOLDED)
  await doc.at('five')
  await fold(doc, 'One').click()
  await doc.mode('Reading')
  await opener(doc).click()
  await menu(doc).getByRole('menuitem', { name: 'Three' }).click()
  expect(await visible(doc)).toContain('three')
  await opener(doc).click()
  await expect(marked(doc)).toHaveText('Three')
  await opener(doc).click()
  await expect(menu(doc)).toBeHidden()
  await doc.mode('Source')
  await expect(opener(doc)).toBeDisabled()
  expect(await doc.text()).toBe(FOLDED)
  await doc.open('no headings')
  await opener(doc).click()
  await expect(menu(doc)).toContainText('No headings yet')
  await page.keyboard.press('Escape')
  await expect(menu(doc)).toBeHidden()
})

test('the outline goes to its heading also when the file changed while it was open, and nowhere when that is gone', async ({ doc, page }) => {
  const text = '# One\n\none\n\n## Notes\n\nfirst\n\n## Notes\n\nsecond\n'
  const pick = async (n, disk) => {
    await doc.open(text)
    await opener(doc).click()
    await doc.disk(disk)
    await menu(doc).getByRole('menuitem').nth(n).click()
    await expect(menu(doc)).toBeHidden()
    return doc.caret()
  }
  const above = `# New\n\nnew words\n\n${text}`
  expect(await pick(2, above)).toBe(above.lastIndexOf('Notes'))
  const without = text.replace('## Notes\n\nfirst\n\n', '')
  expect(await pick(2, without)).toBe(without.indexOf('Notes'))
  // The first of the two is gone, and the other one is not it.
  expect(await pick(1, without)).toBe(0)
  expect(await pick(0, 'nothing\n')).toBe(0)
  await expect(page.locator('.md-heading')).toHaveCount(0)
})

test('a part that is gone is folded no longer, and the next one of the same name is not folded in its place', async ({ doc }) => {
  const text = '# One\n\none\n\n## Notes\n\nfirst\n\n## Notes\n\nsecond\n'
  await doc.open(text)
  await fold(doc, 'Notes').first().click()
  expect(await visible(doc)).not.toContain('first')
  await doc.disk(text.replace('one\n', 'one and more\n').replace('second', 'second and more'))
  expect(await visible(doc)).not.toContain('first')
  expect(await visible(doc)).toContain('second and more')
  await doc.disk(text.replace('## Notes\n\nfirst\n\n', ''))
  expect(await visible(doc)).toContain('second')
  // Two that change places: it is the one with the same words.
  await doc.open(text)
  await fold(doc, 'Notes').first().click()
  await doc.disk('# One\n\none\n\n## Notes\n\nsecond\n\n## Notes\n\nfirst\n')
  expect(await visible(doc)).toContain('second')
  expect(await visible(doc)).not.toContain('first')
})
