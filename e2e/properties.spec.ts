// The properties in a real window: what is typed in a field is saved, the browser's own field for a day, a link in them, and that they stay
// folded for the next file and the next start of agentloft.

import { button, Loft } from './markdown.ts'
import { expect, shown, test, type Page } from './agentloft.ts'

let loft: Loft
test.beforeAll(async () => { loft = await Loft.start() })
test.afterAll(async () => { await loft?.stop() })

const PLAN = '---\nstatus: open  \nupdated: 2026-12-29\ntags: [a, b]\nticket: https://tracker.example.com/HARB-214\n---\n# Plan\n\nWords.\n'
const row = (page: Page, name: string) => shown(page).getByRole('group', { name, exact: true })
const head = (page: Page) => shown(page).locator('.md-props-head button')

test('what is typed in the fields is saved, a day by its parts too', async ({ page }, info) => {
  const p = await loft.project(page, { 'plan.md': PLAN.replaceAll('\n', '\r\n') })
  await p.open('plan.md')
  await row(page, 'status').locator('textarea').click()
  await page.keyboard.press('End')
  await page.keyboard.type(': soon')
  const typed = PLAN.replace('open  ', '"open: soon"  ')
  await expect.poll(() => p.disk('plan.md')).toBe(typed.replaceAll('\n', '\r\n'))
  // By the numbers alone, in the order that the browser has for them here. Safari's field waits for a key before the next.
  const next = info.project.name === 'webkit' ? ['ArrowRight'] : []
  const day = row(page, 'updated').locator('input[type=date]')
  await day.click({ position: { x: 14, y: 15 } })
  for (const part of ['02', '03', '2027']) {
    await page.keyboard.type(part)
    for (const key of part === '2027' ? [] : next) await page.keyboard.press(key)
  }
  await expect.poll(() => p.disk('plan.md')).toBe(typed.replace('2026-12-29', '2027-02-03').replaceAll('\n', '\r\n'))
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => p.disk('plan.md')).toBe(typed.replaceAll('\n', '\r\n'))
})

test('an agent writes the file while a property gets its name, and another one its value', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  await p.open('plan.md')
  await row(page, 'status').getByLabel('Name of status').click()
  await page.keyboard.press('End')
  await page.keyboard.type('es')
  // The row that was there is another one now: it gets nothing of the name, and what was typed is said.
  const now = PLAN.replace('status: open  ', 'state: done').replace('[a, b]', '[a, b, c]')
  p.write('plan.md', now)
  await expect(row(page, 'state')).toBeVisible()
  await expect(shown(page).locator('#md-toast')).toContainText('“statuses”')
  await row(page, 'state').locator('textarea').click()
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await expect.poll(() => p.disk('plan.md')).toBe(now.replace('done', 'done!'))
  // Another value while this one is typed in: both are there.
  p.write('plan.md', now.replace('done', 'done!').replace('HARB-214', 'HARB-7'))
  await expect(row(page, 'ticket').getByRole('link')).toHaveText('tracker.example.com/HARB-7')
  await page.keyboard.type('?')
  await expect.poll(() => p.disk('plan.md')).toBe(now.replace('done', 'done!?').replace('HARB-214', 'HARB-7'))
})

test('an address in them opens as a link of the text does, and nobody is asked', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN.replace('https://tracker.example.com/HARB-214', `${loft.daemon.url}/HARB-214`) })
  await p.open('plan.md')
  const link = row(page, 'ticket').getByRole('link')
  const box = (await link.boundingBox())!
  await page.mouse.move(box.x + 10, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(70)
  await page.mouse.up()
  const pages = async () => Object.values((await p.owner.call('state.sync', {})).pages ?? {}).filter((g) => g.project === p.id).length
  await expect.poll(pages).toBe(1)
  await expect(page.locator('.pnotices .pask')).toHaveCount(0)
})

test('folded in one file they are in the next, and after a new start, until they are unfolded', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN, 'other.md': PLAN.replace('# Plan', '# Other') })
  await p.open('plan.md')
  await expect(head(page)).toHaveAttribute('aria-expanded', 'true')
  await head(page).click()
  await expect(head(page)).toHaveText('4 properties')
  // As a person: the next file takes this page's place, and opened within milliseconds it did so before the choice was out of the page.
  await page.waitForTimeout(300)
  await p.open('other.md')
  await expect(head(page)).toHaveText('4 properties')
  await loft.daemon.restart()
  await page.reload()
  await expect(head(page)).toHaveText('4 properties')
  await head(page).click()
  await expect(head(page)).toHaveAttribute('aria-expanded', 'true')
  await page.reload()
  await expect(head(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(button(page, 'Live')).toBeVisible()
  expect(p.disk('plan.md')).toBe(PLAN)
  expect(p.disk('other.md')).toBe(PLAN.replace('# Plan', '# Other'))
})
