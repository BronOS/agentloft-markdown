// Live, Source and Reading: one text, one editor.

import { expect, test } from '../../testkit/page/test.mjs'

const LONG = 'has words enough to go on over the end of a line of this width, once more and then again, so that it wraps here.'
const PLAN = `# Plan\n\nA **first** line of it.\n\n${Array.from({ length: 60 }, (_, i) => `Part ${i} ${LONG}\n\n`).join('')}The end.\n`
const MODES = ['Live', 'Source', 'Reading']

/** Where words are on the screen. */
const top = (doc, words) => doc.page.evaluate(async (w) => {
  const v = await globalThis.stand.view()
  return v.coordsAtPos(v.state.doc.toString().indexOf(w))?.top ?? null
}, words)
const lines = (doc) => doc.page.locator('.cm-lineNumbers')

test('a file opens in Live: a reading width, in the middle, without line numbers', async ({ doc, page }) => {
  await doc.open(PLAN)
  await expect(page.getByRole('button', { name: 'Live' })).toHaveAttribute('aria-pressed', 'true')
  await expect(lines(doc)).toHaveCount(0)
  const box = await doc.body.boundingBox()
  expect(box.width).toBe(798)
  const rest = await doc.scroller.evaluate((e) => e.clientWidth) - box.width
  expect(Math.abs(box.x - rest / 2)).toBeLessThanOrEqual(1)
  // A click puts the caret there, and one types.
  await page.getByText('first').click()
  await doc.press('End')
  await doc.type(' More.')
  expect(await doc.edited()).toBe(PLAN.replace('line of it.', 'line of it. More.'))
})

test('line numbers are Source’s alone', async ({ doc }) => {
  await doc.open(PLAN)
  for (const [mode, n] of [['Source', 1], ['Reading', 0], ['Source', 1], ['Live', 0]]) {
    await doc.mode(mode)
    await expect(lines(doc)).toHaveCount(n)
  }
})

test('the caret, what is selected, the undo and the unsaved text stay', async ({ doc }) => {
  await doc.open(PLAN)
  await doc.at('first')
  await doc.type('very ')
  const typed = PLAN.replace('first', 'very first')
  const caret = PLAN.indexOf('first') + 5
  for (const mode of ['Source', 'Reading', 'Live', 'Reading', 'Source']) {
    await doc.mode(mode)
    expect(await doc.text()).toBe(typed)
    expect(await doc.caret(), mode).toBe(caret)
  }
  // A mode hands nothing over.
  const given = (await doc.calls('edited')).length
  expect(given).toBe(5)
  // One types on where one was, and undoes all of it.
  // After a pause: what is typed within half a second is one step to undo.
  await doc.page.waitForTimeout(600)
  await doc.type('X')
  expect(await doc.text()).toBe(typed.replace('very first', 'very Xfirst'))
  await doc.mode('Live')
  await doc.press('Mod+z')
  expect(await doc.text()).toBe(typed)
  await doc.press('Mod+z')
  expect(await doc.text()).toBe(PLAN)
  await doc.at('Part 3', { select: true })
  await doc.mode('Reading')
  await doc.mode('Live')
  expect(await doc.caret()).toEqual([PLAN.indexOf('Part 3'), PLAN.indexOf('Part 3') + 6])
})

test('what is on the screen stays there: the caret’s line, or the one at the top', async ({ doc }) => {
  await doc.open(PLAN)
  await doc.at('Part 30')
  const was = await top(doc, 'Part 30')
  for (const mode of ['Source', 'Reading', 'Source', 'Live']) {
    await doc.mode(mode)
    expect(Math.abs((await top(doc, 'Part 30')) - was), mode).toBeLessThanOrEqual(3)
  }
  // The caret is far away now.
  await doc.scrollTo(0)
  await doc.page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const { EditorView } = (await import('/sdk/1/editor.js')).view
    v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.toString().indexOf('Part 12'), { y: 'start' }) })
  })
  await doc.drawn()
  const at = await top(doc, 'Part 12')
  for (const mode of ['Source', 'Reading', 'Live']) {
    await doc.mode(mode)
    expect(Math.abs((await top(doc, 'Part 12')) - at), mode).toBeLessThanOrEqual(3)
  }
  // At the very top one stays at the very top.
  await doc.scrollTo(0)
  for (const mode of MODES) {
    await doc.mode(mode)
    expect(await doc.scroller.evaluate((e) => e.scrollTop), mode).toBe(0)
  }
})

for (const readOnly of [false, true]) {
  test(`Reading has no caret and takes no typing${readOnly ? ', of a read-only file too' : ''}`, async ({ doc, page }) => {
    await doc.open(PLAN, { readOnly })
    if (!readOnly) {
      await doc.at('first')
      await doc.type('very ')
    }
    const text = await doc.text()
    const given = (await doc.calls('edited')).length
    await doc.mode('Reading')
    await page.getByText('Part 1 has').click()
    await expect(doc.body).toBeFocused()
    await expect(page.locator('.cm-cursorLayer')).toBeHidden()
    expect(await doc.body.evaluate((e) => e.isContentEditable)).toBe(false)
    await doc.type('no')
    await doc.press('Enter', 'Backspace', 'Delete', 'Tab', 'Mod+z', 'Alt+ArrowUp')
    await doc.body.focus()
    await doc.paste({ 'text/plain': 'pasted' })
    expect(await doc.text()).toBe(text)
    // Words are still selected and found there.
    await page.getByText('Part 1 has').dblclick()
    expect(await doc.caret()).toHaveLength(2)
    await doc.press('Mod+f')
    await expect(page.getByRole('search')).toBeVisible()
    await expect(page.getByLabel('Replace with')).toHaveCount(0)
    expect(await doc.calls('edited')).toHaveLength(given)
  })
}

// The Markdown language's own keys and pasting do not ask whether a text may be changed, nor does the undo of a selection.
const PIECES = '- one\n- two\n\n1. first\n2. second\n\n> said\n\nSome words here.\n'
const URL = { 'text/plain': 'https://example.com/a' }
for (const [what, readOnly, modes] of [['Reading', false, ['Reading']], ['a read-only file', true, MODES]]) {
  test(`nothing changes the text in ${what}: keys in a list and a quote`, async ({ doc }) => {
    await doc.open(PIECES, { readOnly })
    for (const mode of modes) {
      await doc.mode(mode)
      for (const words of ['one', 'second', 'said']) {
        for (const key of ['Enter', 'Backspace', 'Delete', 'Tab', 'Shift+Tab']) {
          await doc.at(words)
          await doc.press(key)
          expect(await doc.text(), `${key} before “${words}”, ${mode}`).toBe(PIECES)
        }
      }
    }
    expect(await doc.calls('edited')).toEqual([])
    // What another program writes is still shown.
    await doc.disk(PIECES.replace('said', 'said again'))
    expect(await doc.text()).toContain('> said again\n')
    expect(await doc.calls('edited')).toEqual([])
  })

  test(`an address pasted over words makes no link in ${what}`, async ({ doc }) => {
    await doc.open(PIECES, { readOnly })
    for (const mode of modes) {
      await doc.mode(mode)
      await doc.at('words', { select: true })
      await doc.paste(URL)
      expect(await doc.text(), mode).toBe(PIECES)
    }
    expect(await doc.calls('edited')).toEqual([])
  })
}

test('⌘U takes nothing back in Reading, and what was typed can be undone after it', async ({ doc }) => {
  const [undo, redo] = process.platform === 'darwin' ? ['Mod+u', 'Mod+Shift+u'] : ['Mod+u', 'Alt+u']
  await doc.open(PIECES)
  await doc.at('Some')
  await doc.type('x')
  const typed = await doc.text()
  await doc.mode('Reading')
  await doc.press(undo, undo, undo, redo)
  expect(await doc.text()).toBe(typed)
  expect(await doc.calls('edited')).toHaveLength(1)
  await doc.mode('Live')
  await doc.press('Mod+z')
  expect(await doc.text()).toBe(PIECES)
  // Nor does it put back what was undone.
  await doc.mode('Reading')
  await doc.press(redo, redo)
  expect(await doc.text()).toBe(PIECES)
})

test('a read-only file takes no typing in any mode', async ({ doc }) => {
  await doc.open(PLAN, { readOnly: true })
  for (const mode of MODES) {
    await doc.mode(mode)
    await doc.type('no')
  }
  expect(await doc.text()).toBe(PLAN)
  expect(await doc.calls('edited')).toEqual([])
})

test('⌘E goes to Source and back, wherever the keys are, on a Russian keyboard too', async ({ doc, page }) => {
  await doc.open(PLAN)
  const shown = page.locator('[data-to][aria-pressed=true]')
  await doc.at('first')
  await doc.press('Mod+e')
  await expect(shown).toHaveText('Source')
  await doc.press('Mod+e')
  await expect(shown).toHaveText('Live')
  // From Reading, and back there; the keys are on the switch.
  await page.getByRole('button', { name: 'Reading' }).focus()
  await page.keyboard.press('Enter')
  await expect(shown).toHaveText('Reading')
  await expect(page.getByRole('button', { name: 'Reading' })).toBeFocused()
  await doc.press('Mod+e', 'Mod+e')
  await expect(shown).toHaveText('Reading')
  await doc.press('Mod+f', 'Mod+e')
  await expect(shown).toHaveText('Source')
  await page.evaluate(() => {
    const mac = /Mac/.test(navigator.platform)
    const key = { key: 'у', code: 'KeyE', metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true }
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', key))
  })
  await expect(shown).toHaveText('Reading')
  expect(await doc.text()).toBe(PLAN)
})

test('the mode is kept for the page that comes after this one', async ({ doc, page }) => {
  await doc.open(PLAN)
  expect(await doc.calls('keep')).toEqual([])
  await doc.mode('Reading')
  await doc.press('Mod+e')
  const kept = (await doc.calls('keep')).at(-1)[0]
  await doc.open(PLAN, { kept })
  await expect(page.getByRole('button', { name: 'Source' })).toHaveAttribute('aria-pressed', 'true')
  await expect(lines(doc)).toHaveCount(1)
  await doc.press('Mod+e')
  await expect(page.getByRole('button', { name: 'Reading' })).toHaveAttribute('aria-pressed', 'true')
})

test('a text that changed on the disk is shown in each mode', async ({ doc }) => {
  await doc.open(PLAN)
  for (const mode of ['Reading', 'Source', 'Live']) {
    await doc.mode(mode)
    await doc.disk(PLAN.replace('# Plan', `# ${mode}`))
    expect(await doc.text()).toContain(`# ${mode}\n`)
  }
  expect(await doc.calls('edited')).toEqual([])
})

test('the switch is clear of the find bar', async ({ doc, page }) => {
  await doc.open(PLAN)
  const tools = page.locator('#tools')
  const { y } = await tools.boundingBox()
  await doc.press('Mod+f')
  const find = await page.locator('.cm-panels-top').boundingBox()
  await expect.poll(async () => (await tools.boundingBox()).y).toBe(find.height + y)
  await doc.press('Escape')
  await expect.poll(async () => (await tools.boundingBox()).y).toBe(y)
})

test('an agentloft without what this needs says so, and opens nothing', async ({ doc, page }) => {
  // Its editor has no `notesIn` either: a page that imports it by its name would show nothing at all.
  await page.route('**/sdk/1/editor.js', async (route) => {
    const answer = await route.fetch()
    const now = await answer.text()
    const before = now.replace(/[\w$]+ as notesIn,/, '')
    expect(before).not.toBe(now)
    await route.fulfill({ response: answer, body: before })
  })
  await doc.open(PLAN, { old: true })
  await expect(page.getByRole('alert')).toContainText('needs agentloft 0.12.0')
  await expect(page.locator('.cm-editor')).toHaveCount(0)
  await expect(page.getByRole('button')).toHaveCount(0)
})

test('Source has the colours of the source, and Live its own looks', async ({ doc, page }) => {
  await doc.open('# Head\n\nSome `code`\n\n```ts\nconst a = 1\n```\n', { kept: { mode: 'source', back: 'live' } })
  const look = (words) => doc.body.locator('span', { hasText: words }).last().evaluate((e) => {
    const { color, fontWeight } = getComputedStyle(e)
    return [color !== getComputedStyle(e.closest('.cm-content')).color, Number(fontWeight) >= 600]
  })
  await expect.poll(() => look('const')).toEqual([true, false])
  expect(await look(/^code$/)).toEqual([true, false])
  expect(await look('Head')).toEqual([false, true])
  await doc.mode('Live')
  await page.locator('.md-code').waitFor()
  expect(await look(/^code$/)).toEqual([false, false])
})
