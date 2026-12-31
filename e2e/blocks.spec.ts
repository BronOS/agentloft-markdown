// Blocks in a real window: Copy reaches the clipboard, and Esc closes the outline before it closes the overlay that the file is in.

import { button, Loft } from './markdown.ts'
import { expect, mark, shown, test, text } from './agentloft.ts'

let loft: Loft
test.beforeAll(async () => { loft = await Loft.start() })
test.afterAll(async () => { await loft?.stop() })

const PLAN = '# Plan\n\n```sh\nmake all\n  make more\n```\n\n## Next\n\nlast\n'

test('Copy puts the code on the clipboard', async ({ page, browserName }) => {
  // Only Chromium lets a test read it.
  if (browserName === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const p = await loft.project(page, { 'plan.md': PLAN })
  await p.open('plan.md')
  await shown(page).getByText('make all').hover()
  await button(page, 'Copy').click()
  await expect(button(page, 'Copied')).toBeVisible()
  // It was a click in this page: nobody is asked.
  await expect(page.getByText('wants to copy')).toHaveCount(0)
  if (browserName === 'chromium') await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('make all\n  make more')
  expect(p.disk('plan.md')).toBe(PLAN)
})

test('in an overlay Esc closes the outline, and the overlay only after it', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  // As agentloft's own specs do it: open in the window first, then put over it, where a click on its mark shows it.
  const { id: file, generation } = await p.open('plan.md')
  await p.owner.call('files.place', { file, generation, place: 'overlay' })
  await mark(page).click()
  await expect(text(page)).toHaveAccessibleName('plan.md: text')
  await button(page, 'Outline').click()
  const next = shown(page).getByRole('menuitem', { name: 'Next' })
  await expect(next).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(next).toBeHidden()
  await expect(text(page)).toBeVisible()
  await button(page, 'Outline').click()
  await next.click()
  await page.keyboard.type('Now: ')
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN.replace('Next', 'Now: Next'))
})
