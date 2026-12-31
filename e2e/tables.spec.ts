// Cells in a real window: what one types is on the disk, what others write there comes to one's hands without taking the cell away, and
// the keys that agentloft and the text share go to who has them.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { button, click, Loft } from './markdown.ts'
import { expect, mark, shown, test, text } from './agentloft.ts'
import type { Page } from './agentloft.ts'

let loft: Loft
test.beforeAll(async () => { loft = await Loft.start() })
test.afterAll(async () => { await loft?.stop() })

const PLAN = '# Plan\n\n| Name | Work |\n|---|---|\n| Alpha | 1 day |\n| Beta | [spec](spec.md) |\n\nlast\n'
const cell = (page: Page, r: number, c: number) => shown(page).locator('.md-table tr').nth(r).locator('th, td').nth(c)
/** The cell that has the keys, by what it is called. */
const open = (page: Page) => shown(page).locator('.md-table td .cm-content:focus, .md-table th .cm-content:focus')

test('a cell is typed in, saved, changed on disk beside one, and undone', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN, 'spec.md': '# Spec\n' })
  await p.open('plan.md')
  await cell(page, 1, 0).click()
  await page.keyboard.press('End')
  await page.keyboard.type(' one')
  const one = PLAN.replace('Alpha', 'Alpha one')
  await expect.poll(() => p.disk('plan.md')).toBe(one)
  await expect(open(page)).toHaveAccessibleName('Name, row 1')

  const more = one.replace('# Plan', '# The plan').replace('| Beta', '| New | x |\n| Beta').replace('last', 'the last')
  writeFileSync(join(p.folder, 'plan.md'), more)
  await expect(cell(page, 2, 0)).toHaveText('New')
  await expect(open(page)).toHaveAccessibleName('Name, row 1')
  await page.keyboard.type(' two')
  await expect.poll(() => p.disk('plan.md')).toBe(more.replace('one', 'one two'))

  // What one typed is undone, and what the others wrote stays.
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => p.disk('plan.md')).toBe(more.replace('Alpha one', 'Alpha'))
  await expect(open(page)).toHaveAccessibleName('Name, row 1')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+i')
  await expect.poll(() => p.disk('plan.md')).toBe(more.replace('Alpha one', '*Alpha*'))
})

test('⌘B is for bold in a cell too', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  await p.open('plan.md')
  await cell(page, 1, 0).click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+b')
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN.replace('Alpha', '**Alpha**'))
})

test('in an overlay Esc leaves the cell and then closes the overlay; the find bar goes before both', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  const { id: file, generation } = await p.open('plan.md')
  await p.owner.call('files.place', { file, generation, place: 'overlay' })
  await mark(page).click()
  await expect(text(page)).toHaveAccessibleName('plan.md: text')
  await cell(page, 1, 0).click()
  await page.keyboard.press('ControlOrMeta+f')
  const find = shown(page).getByRole('search')
  await expect(find).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(find).toBeHidden()
  await expect(open(page)).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(open(page)).toHaveCount(0)
  await expect(text(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(text(page)).toBeHidden()
  expect(p.disk('plan.md')).toBe(PLAN)
})

test('a link in a cell opens with one click, and nobody is asked', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN, 'spec.md': '# Spec\n' })
  await p.open('plan.md')
  await click(page, 'spec')
  await expect(text(page)).toHaveAccessibleName('spec.md: text')
  expect(p.disk('plan.md')).toBe(PLAN)
})

test('the file goes to Reading and the cell with it', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  await p.open('plan.md')
  await cell(page, 1, 0).click()
  await button(page, 'Reading').click()
  await expect(open(page)).toHaveCount(0)
  await cell(page, 1, 0).click()
  await page.keyboard.type('x')
  await button(page, 'Live').click()
  await cell(page, 1, 0).click()
  await page.keyboard.press('End')
  await page.keyboard.type('y')
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN.replace('Alpha', 'Alphay'))
})

test('a row and a column are dragged and undone, and a table is changed from its menu', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  await p.open('plan.md')
  const drag = async (handle: string, from: [number, number], to: [number, number]) => {
    await cell(page, ...from).hover()
    const at = (await shown(page).locator(handle).boundingBox())!
    const end = (await cell(page, ...to).boundingBox())!
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await page.mouse.down()
    await page.mouse.move(end.x + end.width - 6, end.y + end.height - 6, { steps: 5 })
    await page.mouse.up()
  }
  await drag('.md-rh', [1, 0], [2, 0])
  const rows = PLAN.replace('| Alpha | 1 day |\n| Beta | [spec](spec.md) |', '| Beta | [spec](spec.md) |\n| Alpha | 1 day |')
  await expect.poll(() => p.disk('plan.md')).toBe(rows)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN)
  await drag('.md-ch', [1, 0], [1, 1])
  await expect.poll(() => p.disk('plan.md')).toContain('| Work | Name |')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN)
  await page.keyboard.press('ControlOrMeta+/')
  await expect(button(page, 'Column: Name')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await shown(page).getByRole('menuitem', { name: 'Delete the row' }).click()
  await expect.poll(() => p.disk('plan.md')).toBe(PLAN.replace('| Alpha | 1 day |\n', ''))
})

test('in an overlay Esc ends a drag, a menu and the handles before it closes the overlay', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  const { id: file, generation } = await p.open('plan.md')
  await p.owner.call('files.place', { file, generation, place: 'overlay' })
  await mark(page).click()
  await expect(text(page)).toHaveAccessibleName('plan.md: text')
  await cell(page, 1, 0).click()
  const at = (await shown(page).locator('.md-rh').boundingBox())!
  await page.mouse.move(at.x + 8, at.y + 12)
  await page.mouse.down()
  await page.mouse.move(at.x + 20, at.y + 60, { steps: 4 })
  await expect(shown(page).locator('.md-drop')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(shown(page).locator('.md-drop')).toBeHidden()
  await page.mouse.up()
  await page.keyboard.press('ControlOrMeta+/')
  await page.keyboard.press('Enter')
  await expect(shown(page).getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(shown(page).getByRole('menu')).toBeHidden()
  await expect(button(page, 'Column: Name')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(open(page)).toHaveAccessibleName('Name, row 1')
  await expect(text(page)).toBeVisible()
  expect(p.disk('plan.md')).toBe(PLAN)
})
