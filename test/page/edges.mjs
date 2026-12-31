// The caret at the edge of a line whose first or last piece has its marks hidden.

import { expect, test } from '../../testkit/page/test.mjs'

const LINES = [
  'some **bold**', '**Note:** text', 'See [docs](u)', '[docs](u) there', '**all of it**', 'a *i* then **b**', '`code` and `code`',
  '~~gone~~', '- **item** and *more*', '# *Title* of **it**', '***both***', '> **said**', 'שלום **עולם**', '**[w](u)**',
  '**wrapped** with words enough to go on over the end of a line of this width, once more and then again, and so on to a third **line**',
]
const MAC = process.platform === 'darwin'
const [END, HOME] = MAC ? [['End', 'Mod+ArrowRight'], ['Home', 'Mod+ArrowLeft']] : [['End'], ['Home']]
/** Beside the first and the last row of a line's words, on the screen. */
const rows = (doc, from) => doc.page.evaluate(async (a) => {
  const v = await globalThis.stand.view()
  const box = v.contentDOM.getBoundingClientRect()
  const range = document.createRange()
  range.selectNodeContents(v.domAtPos(a).node.parentElement.closest('.cm-line') ?? v.domAtPos(a).node)
  const all = [...range.getClientRects()].filter((r) => r.width > 5 && r.height > 5).map((r) => (r.top + r.bottom) / 2)
  return { left: box.left + 4, right: box.right - 4, top: Math.min(...all), bottom: Math.max(...all) }
}, from)

for (const line of LINES) {
  test(`the caret goes to the edge of the line, and not into its piece: ${line.slice(0, 30)}`, async ({ doc, page }) => {
    const text = `before\n\n${line}\n\nafter\n`
    await doc.open(text)
    const from = text.indexOf(line)
    const to = from + line.length
    const rtl = line.startsWith('ש')
    /** The words begin after the marks that hang beside them; on their line both are its start. */
    const starts = [from, from + (/^(?:- |# |> )/.exec(line)?.[0].length ?? 0)]
    const middle = line.includes('wrapped') ? null : from + Math.floor(line.length / 2)
    const put = (pos) => page.evaluate(async (p) => (await globalThis.stand.view()).dispatch({ selection: { anchor: p } }), pos)
    if (middle !== null && !rtl) {
      for (const key of END) {
        await put(middle)
        await doc.drawn()
        await doc.press(key)
        expect(await doc.caret(), key).toBe(to)
      }
      for (const key of HOME) {
        await put(middle)
        await doc.drawn()
        await doc.press(key)
        expect(starts, key).toContain(await doc.caret())
      }
    }
    // By the mouse, beside the words, with the caret elsewhere: every mark is hidden.
    for (const [side, y, wanted] of [['right', 'bottom', [to]], ['left', 'top', starts]]) {
      await doc.at('before')
      const at = await rows(doc, from)
      await page.mouse.click(rtl ? at[side === 'right' ? 'left' : 'right'] : at[side], at[y])
      expect(wanted, `a click at the ${side}`).toContain(await doc.caret())
    }
  })
}

test('the arrows up and down go to the end of a line that ends with a piece, and beside its start', async ({ doc }) => {
  const text = 'a line that is longer than the next\n**some** **bold**\na line that is longer than that one\n'
  await doc.open(text)
  const end = text.indexOf('\na line that is longer than that')
  await doc.at('next')
  await doc.press('ArrowDown')
  expect(await doc.caret()).toBe(end)
  await doc.at('that one')
  await doc.press('ArrowUp')
  expect(await doc.caret()).toBe(end)
  await doc.at('a line')
  await doc.press('ArrowDown')
  expect(await doc.caret()).toBe(text.indexOf('**some'))
})

test('the arrows pass over no line, whatever it begins and ends with', async ({ doc, page }) => {
  const lines = [
    '# *One*', '**two**', '[three](u) **x**', '- **four**', '> *five*', '```', 'code', '```', '**six**', '## **seven**',
    '`eight`', '**nine**',
  ]
  await doc.open(lines.join('\n'))
  const line = () => page.evaluate(async () => {
    const { state } = await globalThis.stand.view()
    return state.doc.lineAt(state.selection.main.head).number
  })
  for (const at of ['One', 'x**']) {
    await doc.at(at)
    for (let n = await line(); n < lines.length; n++) {
      expect(await line()).toBe(n)
      await doc.press('ArrowDown')
      await doc.drawn()
    }
    for (let n = lines.length; n > 1; n--) {
      expect(await line()).toBe(n)
      await doc.press('ArrowUp')
      await doc.drawn()
    }
  }
})

test('what is deleted to the edge of a line takes its marks along', async ({ doc }) => {
  test.skip(!MAC, 'the keys that delete to the edge of a line are the Mac’s')
  await doc.open('**Note:** text\n\nsome **bold**\n')
  await doc.at('text', { after: true })
  await doc.press('Mod+Backspace')
  expect(await doc.text()).toBe('\n\nsome **bold**\n')
  await doc.at('some')
  await doc.press('Shift+End', 'Delete')
  expect(await doc.text()).toBe('\n\n\n')
})

test('a word at the edge of a line is selected alone, and a drag beyond the edge takes the marks', async ({ doc, page }) => {
  const text = 'some **bold**\n\nlast\n'
  await doc.open(text)
  await doc.at('last')
  const at = await page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const [some, bold] = [v.coordsAtPos(2), v.coordsAtPos(8)]
    return { y: (some.top + some.bottom) / 2, some: some.left, bold: bold.left, right: v.contentDOM.getBoundingClientRect().right - 4 }
  })
  await page.mouse.dblclick(at.bold, at.y)
  expect(await doc.caret()).toEqual([7, 11])
  await doc.at('last')
  await page.mouse.move(at.some, at.y)
  await page.mouse.down()
  await page.mouse.move(at.right, at.y, { steps: 8 })
  await page.mouse.up()
  expect(await doc.caret()).toEqual([2, 13])
})

test('what is hidden takes no room one could see', async ({ doc, page }) => {
  await doc.open(`before\n\n[w](https://example.com/${'long/'.repeat(60)})! and **b**! x\n`)
  await doc.at('before')
  const wide = await page.locator('.md-off').evaluateAll((all) => all.map((e) => e.getBoundingClientRect().width))
  expect(wide).toHaveLength(4)
  for (const w of wide) expect(w).toBeLessThan(.25)
})

test('a click at the edge of a bold word in the middle of a line never lands between its stars', async ({ doc, page }) => {
  const text = 'some **bold** words\n\nlast\n'
  await doc.open(text)
  for (const edge of [7, 11]) {
    for (let dx = -2; dx <= 2; dx += .5) {
      await doc.at('last')
      const { x, y } = await page.evaluate(async (p) => {
        const r = (await globalThis.stand.view()).coordsAtPos(p, p === 7 ? 1 : -1)
        return { x: r.left, y: (r.top + r.bottom) / 2 }
      }, edge)
      await page.mouse.click(x + dx, y)
      expect([6, 12]).not.toContain(await doc.caret())
    }
  }
})
