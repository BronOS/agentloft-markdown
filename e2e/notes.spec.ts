// Notes for an agent in a real window: agentloft's own button and list, on words of the text, of a cell and of a block of code. What a
// note says is agentloft's; this page only says where it is.

import { button, Loft } from './markdown.ts'
import { expect, mark, shown, test, text } from './agentloft.ts'
import type { Locator, Page } from './agentloft.ts'

let loft: Loft
test.beforeAll(async () => { loft = await Loft.start() })
test.afterAll(async () => { await loft?.stop() })

const PLAN = `# Plan

Retry the webhook a few times.

## Steps

| Step | Wait |
|---|---|
| First | one second |
| Last | an hour |

\`\`\`js
const most = 5
\`\`\`
`
const over = (page: Page) => page.locator('dialog.ovl[open]')
const list = (page: Page) => over(page).getByRole('complementary', { name: 'Notes' })
const add = (page: Page) => over(page).getByRole('group', { name: 'Selected text' }).getByRole('button', { name: /^Add note/ })
const cell = (page: Page, r: number, c: number) => shown(page).locator('.md-table tr').nth(r).locator('th, td').nth(c)
const marked = (at: Locator) => at.locator('.al-note')

/** The file in an overlay, opened there: only so agentloft takes notes on it, and not on one that comes over from a tab. */
async function plan(page: Page) {
  const p = await loft.project(page, { 'plan.md': PLAN })
  await page.goto(`${loft.daemon.url}/p/${p.id}`)
  await p.owner.call('files.open', { project: p.id, path: 'plan.md', keep: true, place: 'overlay' })
  await mark(page).click()
  await expect(over(page)).toBeVisible()
  await expect(text(page)).toHaveAccessibleName('plan.md: text')
  return p
}

/** Drags the mouse over these words, from the first letter to the last. */
async function select(page: Page, at: Locator, words: string) {
  // The panel beside the text opens in a moment, and the text moves with it.
  await expect(async () => {
    const was = await at.boundingBox()
    await page.waitForTimeout(150)
    expect(await at.boundingBox()).toEqual(was)
  }).toPass()
  const [frame, own] = [(await page.locator('.vframe[data-file]:not([hidden]) iframe').boundingBox())!, await at.evaluate((el, what) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let t = walk.nextNode(); t !== null; t = walk.nextNode()) {
      const from = t.nodeValue!.indexOf(what)
      if (from < 0) continue
      const range = document.createRange()
      range.setStart(t, from)
      range.setEnd(t, from + what.length)
      const { left, right, top, height } = range.getBoundingClientRect()
      return { left: left + 1, right: right - 1, y: top + height / 2 }
    }
    throw new Error(`“${what}” is not there`)
  }, words)]
  await page.mouse.move(frame.x + own.left, frame.y + own.y)
  await page.mouse.down()
  await page.mouse.move(frame.x + own.right, frame.y + own.y, { steps: 6 })
  await page.mouse.up()
}

async function note(page: Page, at: Locator, words: string, says: string) {
  await select(page, at, words)
  await add(page).click()
  await expect(over(page).getByRole('group', { name: 'New note' }).getByRole('textbox')).toBeFocused()
  await expect(shown(page).locator('.al-writing').first()).toBeVisible()
  await page.keyboard.type(says)
  await page.keyboard.press('Enter')
  await expect(over(page).getByRole('group', { name: 'New note' })).toHaveCount(0)
}

test('notes on the text, a cell and code move with an edit above them, and the list goes to each', async ({ page }) => {
  test.setTimeout(60_000)
  const p = await plan(page)
  const words = shown(page).locator('.cm-line', { hasText: 'Retry' })
  await note(page, words, 'a few times', 'How many?')

  // Beside a cell agentloft's button stands at the table's edge, and does not cover it.
  await cell(page, 1, 1).click()
  await select(page, cell(page, 1, 1), 'one second')
  const [table, press] = [(await shown(page).locator('.md-around').boundingBox())!, (await add(page).boundingBox())!]
  expect(press.y >= table.y + table.height - 1 || press.y + press.height <= table.y + 1).toBe(true)
  await page.screenshot({ path: test.info().outputPath('selected-in-a-cell.png') })
  await note(page, cell(page, 1, 1), 'one second', 'Longer')
  await note(page, shown(page).locator('.md-raw', { hasText: 'most' }), 'most', 'A better name')
  await expect(list(page).locator('.ln')).toHaveText(['Line 3', 'Line 9', 'Line 13'])
  await expect(marked(shown(page).locator('#text'))).toHaveText(['a few times', 'one second', 'most'])
  await expect(shown(page).locator('.al-num')).toHaveText(['1', '2', '3'])

  // The keys are the cell's again after a click, and what is typed above moves all of them.
  await cell(page, 0, 0).click()
  await page.keyboard.press('End')
  await page.keyboard.type('s')
  await words.click()
  await page.keyboard.press('Home')
  await page.keyboard.type('Now. ')
  await page.keyboard.press('Enter')
  await expect(list(page).locator('.ln')).toHaveText(['Line 4', 'Line 10', 'Line 14'])
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN.replace('Retry', 'Now. \nRetry').replace('| Step |', '| Steps |'))
  await page.screenshot({ path: test.info().outputPath('notes.png') })

  // In a folded part, which opens for it.
  await shown(page).locator('.md-heading', { hasText: 'Steps' }).hover()
  await shown(page).locator('.md-heading', { hasText: 'Steps' }).locator('.md-fold').click()
  await expect(shown(page).locator('.md-more')).toHaveAccessibleName('Show this part, with notes 2, 3')
  await page.screenshot({ path: test.info().outputPath('folded.png') })
  await list(page).getByRole('button', { name: 'one second' }).click()
  await expect(cell(page, 1, 1).locator('.al-flash')).toHaveText('one second')
  await expect(shown(page).locator('.md-more')).toHaveCount(0)
  // And from its number to the list.
  await list(page).getByRole('button', { name: 'Hide the notes' }).click()
  await expect(list(page)).toBeHidden()
  await shown(page).locator('.al-num').nth(1).click()
  await expect(list(page)).toBeVisible()
})

test('a note is written in Reading too, on a cell that nobody types in', async ({ page }) => {
  const p = await plan(page)
  await button(page, 'Reading').click()
  await note(page, cell(page, 2, 1), 'an hour', 'Too long')
  await expect(list(page).locator('.ln')).toHaveText(['Line 10'])
  await expect(marked(cell(page, 2, 1))).toHaveText('an hour')
  await note(page, shown(page).locator('.cm-line', { hasText: 'Retry' }), 'webhook', 'Which one?')
  await expect(list(page).locator('.ln')).toHaveText(['Line 3', 'Line 10'])
  await page.screenshot({ path: test.info().outputPath('reading.png') })
  await button(page, 'Live').click()
  await expect(marked(shown(page).locator('#text'))).toHaveText(['webhook', 'an hour'])
  await expect(text(page)).toBeVisible()
  expect(p.disk('plan.md')).toBe(PLAN)
})

test('a row and a column take their notes along in agentloft’s list too, and an undo brings them back', async ({ page }) => {
  const p = await plan(page)
  await cell(page, 1, 1).click()
  await note(page, cell(page, 1, 1), 'one second', 'Longer')
  // The bar for bold and the like comes back with the keys, and lies over the row below while something is selected.
  const bar = shown(page).getByRole('toolbar', { name: 'Format the selected text' })
  await expect(bar).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(bar).toBeHidden()
  await note(page, cell(page, 2, 1), 'an hour', 'Shorter')
  const lines = list(page).locator('.ln')
  await expect(lines).toHaveText(['Line 9', 'Line 10'])
  await cell(page, 1, 0).click()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(cell(page, 2, 1).locator('.al-note')).toHaveText('one second')
  // Both changed places, and neither is said to be gone.
  await expect(lines).toHaveText(['Line 9', 'Line 10'])
  // The list goes by the lines, so the two change places there too, a moment later: a click before that may meet neither.
  await expect(list(page).getByRole('button', { name: /^(?:.*)(?:one second|an hour)/ })).toHaveText([/an hour/, /one second/])
  // It is shown for less than a second, which a look now and then may miss.
  const flash = shown(page).locator('.md-around').evaluate((all) => new Promise((seen) => {
    const look = () => {
      const at = all.querySelector('.al-flash')
      if (at) seen(`${(at.closest('tr') as HTMLTableRowElement).rowIndex}: ${at.textContent}`)
    }
    new MutationObserver(look).observe(all, { subtree: true, childList: true, attributes: true })
    setTimeout(() => seen('never'), 8000)
  }))
  await list(page).getByRole('button', { name: 'one second' }).click()
  expect(await flash).toBe('2: one second')
  await cell(page, 2, 0).click()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(cell(page, 1, 1).locator('.al-note')).toHaveText('one second')
  await expect(cell(page, 2, 1).locator('.al-note')).toHaveText('an hour')
  await expect(lines).toHaveText(['Line 9', 'Line 10'])
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN)
})
