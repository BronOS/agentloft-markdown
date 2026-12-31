// Files that Live is slow with: they are shown as source, which says why, and Live is one press away.

import { expect, test } from '../../testkit/page/test.mjs'

const table = (rows) => `# A table\n\n| a | b | c | d |\n|---|---|---|---|\n${'| one | two | three | four |\n'.repeat(rows)}\nAfter it\n`
const LONG = `# Long\n\n${'Some **bold** words in a line of a long file, and more of them.\n\n'.repeat(80_000)}`
const why = (doc) => doc.page.locator('.why')
const mode = (doc) => doc.page.locator('#tools [aria-pressed=true]')
const live = (doc) => why(doc).getByRole('button', { name: 'Show it live' })

test('a file of 5 MB opens as source and says why; its button shows it live, and it does not come back', async ({ doc }) => {
  await doc.open(LONG)
  await expect(mode(doc)).toHaveText('Source')
  await expect(why(doc).getByRole('status')).toContainText('Shown as source: this file is 5 MB')
  await expect(why(doc)).toContainText('Live can be slow with a text this long.')
  // Nobody chose it, so the next page asks anew.
  expect(await doc.calls('keep')).toEqual([])
  // The switch, the notice and the text do not lie over each other.
  const [tools, notice, first] = await Promise.all([doc.page.locator('#tools'),
    why(doc).locator('.al-notice'), doc.body.locator('.cm-line').first()]
    .map((l) => l.boundingBox()))
  expect(notice.y).toBeGreaterThanOrEqual(tools.y + tools.height)
  expect(first.y).toBeGreaterThanOrEqual(notice.y + notice.height)

  await live(doc).press('Enter')
  await expect(mode(doc)).toHaveText('Live')
  await expect(why(doc)).toHaveCount(0)
  await expect(doc.body.locator('.md-heading')).toContainText('Long')
  expect(await doc.calls('keep')).toEqual([[{ mode: 'live', back: 'live' }]])
  // The keys are in the text.
  await expect(doc.body).toBeFocused()
  await doc.mode('Source')
  await expect(why(doc)).toHaveCount(0)
})

test('a file with a table of 6,000 cells does too, and ⌘E is as good as the button', async ({ doc }) => {
  await doc.open(table(1500))
  await expect(why(doc)).toContainText('Shown as source: a table here has 6,004 cells')
  await expect(doc.page.locator('.md-table')).toHaveCount(0)
  await doc.press('Mod+e')
  await expect(mode(doc)).toHaveText('Live')
  await expect(why(doc)).toHaveCount(0)
  await expect(doc.page.locator('.md-table')).toHaveCount(1)
})

test('a smaller table, many small ones, and what the person chose before are shown as they were asked for', async ({ doc }) => {
  await doc.open(table(1000))
  await expect(mode(doc)).toHaveText('Live')
  await doc.open(`${table(3)}\n`.repeat(1500))
  await expect(mode(doc)).toHaveText('Live')
  await doc.open(table(1500), { kept: { mode: 'reading', back: 'reading' } })
  await expect(mode(doc)).toHaveText('Reading')
  await expect(why(doc)).toHaveCount(0)
})

test('who chooses while the text still comes keeps the choice', async ({ doc, page }) => {
  await doc.open(table(1500), { slowText: true })
  await page.getByRole('button', { name: 'Reading', exact: true }).click()
  await page.evaluate(() => { globalThis.stand.come() })
  await expect(doc.body.locator('table')).toBeVisible()
  await expect(mode(doc)).toHaveText('Reading')
  await expect(why(doc)).toHaveCount(0)
})

test('the text is asked for with the time that the editor gives it', async ({ doc }) => {
  await doc.open('Words')
  expect(await doc.calls('text')).toEqual([[{ ends: true, within: 60_000 }]])
})

test('the find bar comes below the notice, and the switch stays where it is', async ({ doc }) => {
  await doc.open(table(1500))
  const tools = doc.page.locator('#tools')
  const before = await tools.boundingBox()
  await doc.at('After it')
  await doc.press('Mod+f')
  const bar = doc.page.locator('.cm-panels-top')
  await expect(bar).toBeVisible()
  await doc.drawn()
  expect(await tools.boundingBox()).toEqual(before)
  const [notice, below] = [await why(doc).boundingBox(), await bar.boundingBox()]
  expect(below.y).toBeGreaterThanOrEqual(notice.y + notice.height - 1)
})

test('at the limit a key in Live still takes less than a tenth of a second', async ({ doc }) => {
  await doc.open(table(1240))
  await expect(mode(doc)).toHaveText('Live')
  // In the middle of the table: a cell there has all the others around it.
  const cell = doc.page.locator('.md-table tr').nth(620).locator('td').nth(1)
  await cell.click()
  await doc.press('End')
  const quickest = await doc.page.evaluate(async () => {
    const v = await globalThis.stand.view()
    if (!document.activeElement?.closest('td')) throw new Error('the keys are not in the cell')
    const times = []
    for (let i = 0; i < 12; i++) {
      const start = performance.now()
      document.execCommand('insertText', false, 'x')
      // The cell's editor hears of it in a microtask.
      await Promise.resolve()
      v.measure()
      void v.contentDOM.offsetHeight
      times.push(performance.now() - start)
      await new Promise((r) => setTimeout(r))
    }
    return Math.min(...times)
  })
  await expect(cell).toHaveText(`two${'x'.repeat(12)}`)
  expect(await doc.text()).toContain(`| one | two${'x'.repeat(12)} | three |`)
  expect(quickest).toBeLessThan(100)
})
