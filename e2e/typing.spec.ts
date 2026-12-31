// Formatting in a real window: ⌘B is bold in the text and agentloft's left panel beside it, and the bar over what is selected stands clear
// of agentloft's own button for a note.

import { button, Loft } from './markdown.ts'
import { expect, mark, ownSettings, shown, test, text } from './agentloft.ts'
import type { Page } from './agentloft.ts'

let loft: Loft
test.beforeAll(async () => { loft = await Loft.start() })
test.afterAll(async () => { await loft?.stop() })

const PLAN = '# Plan\n\nRetry the webhook now.\n\n| Step | Wait |\n|---|---|\n| First | second |\n'
const word = (page: Page, words: string) => shown(page).getByText(words, { exact: true })
const bar = (page: Page) => shown(page).getByRole('toolbar', { name: 'Format the selected text' })

test('⌘B is bold in the text and in a cell, and the left panel’s in Reading and beside the text', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  await p.open('plan.md')
  await ownSettings(page.context(), { preset: 'cmd' })
  const left = page.getByRole('button', { name: 'Left panel' })
  const was = (await left.getAttribute('aria-pressed'))!
  await left.focus()
  await page.keyboard.press('Meta+b')
  await expect(left).not.toHaveAttribute('aria-pressed', was)
  await left.click()
  await expect(left).toHaveAttribute('aria-pressed', was)

  await shown(page).locator('.cm-line', { hasText: 'Retry' }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  await page.keyboard.press('Meta+b')
  const bold = PLAN.replace('Retry the webhook now.', '**Retry the webhook now.**')
  await expect.poll(() => p.disk('plan.md')).toBe(bold)
  await page.keyboard.press('Meta+b')
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN)
  await word(page, 'second').dblclick()
  await page.keyboard.press('Meta+b')
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN.replace('second', '**second**'))
  await page.keyboard.press('Meta+b')
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN)
  await expect(left).toHaveAttribute('aria-pressed', was)

  await button(page, 'Reading').click()
  await page.keyboard.press('Meta+b')
  await expect(left).not.toHaveAttribute('aria-pressed', was)
  expect(p.disk('plan.md')).toBe(PLAN)
})

test('in an overlay the bar is clear of the button for a note, over the text and over a cell', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  await page.goto(`${loft.daemon.url}/p/${p.id}`)
  await p.owner.call('files.open', { project: p.id, path: 'plan.md', keep: true, place: 'overlay' })
  await mark(page).click()
  await expect(text(page)).toHaveAccessibleName('plan.md: text')
  const note = page.locator('dialog.ovl[open]').getByRole('group', { name: 'Selected text' }).getByRole('button', { name: /^Add note/ })
  for (const words of ['Plan', 'Retry the webhook now.', 'Step', 'second']) {
    await word(page, words).first().dblclick()
    await expect(note).toBeVisible()
    await expect(bar(page)).toBeVisible()
    await expect(async () => {
      const [a, b] = [(await bar(page).boundingBox())!, (await note.boundingBox())!]
      const apart = a.x >= b.x + b.width || a.x + a.width <= b.x || a.y >= b.y + b.height || a.y + a.height <= b.y
      expect(apart, `${words}: ${JSON.stringify({ a, b })}`).toBe(true)
    }).toPass({ timeout: 4000 })
    await page.screenshot({ path: test.info().outputPath(`bar-${words.split(' ')[0]}.png`) })
    // Else it lies over what is selected next.
    if (words !== 'second') await page.keyboard.press('ArrowRight')
  }
  await bar(page).getByRole('button', { name: 'Bold' }).click()
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN.replace('second', '**second**'))
  // Escape in the bar goes back to the text, and the overlay stays.
  await page.keyboard.press('Alt+F10')
  await expect(bar(page).getByRole('button', { name: 'Bold' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(shown(page).locator('.md-table .cm-content')).toBeFocused()
  await expect(page.locator('dialog.ovl[open]')).toBeVisible()
})

test('Escape closes the menu of `/`, and not the overlay', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': 'Words\n\n' })
  await page.goto(`${loft.daemon.url}/p/${p.id}`)
  await p.owner.call('files.open', { project: p.id, path: 'plan.md', keep: true, place: 'overlay' })
  await mark(page).click()
  await text(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('/')
  const menu = shown(page).getByRole('listbox', { name: 'Add' })
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(page.locator('dialog.ovl[open]')).toBeVisible()
  await expect.poll(() => p.disk('plan.md')).toBe('Words\n\n/')
})
