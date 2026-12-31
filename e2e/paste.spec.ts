// Pictures in a real window: a pasted one is saved beside the file at once, for more and for a dropped one agentloft asks the person. The
// clipboard is the test's own: a real one would be that of whoever sits at this computer.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { alone, button, Loft } from './markdown.ts'
import { expect, shown, test, text } from './agentloft.ts'
import type { Page } from './agentloft.ts'

let loft: Loft
test.beforeAll(async () => { loft = await Loft.start() })
test.afterAll(async () => { await loft?.stop() })

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg=='
const PLAN = '# Plan\n\nRetry the webhook now.\n\n| Step | Wait |\n|---|---|\n| First | second |\n'
const ask = (page: Page) => page.getByRole('dialog', { name: 'Markdown wants to save a picture' })

/** CodeMirror has empty ones of its own. */
const pictures = (page: Page) => shown(page).locator('img:not(.cm-widgetBuffer)')

/** From now on ⌘V pastes pictures with these names, in the very act of the key. */
const holds = (page: Page, names: string[]) => text(page).evaluate((_, [png, all]) => {
  const of = globalThis as unknown as { pastes?: AbortController }
  of.pastes?.abort()
  of.pastes = new AbortController()
  addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'v' || !(e.metaKey || e.ctrlKey)) return
    e.preventDefault()
    const data = new DataTransfer()
    for (const name of all!) data.items.add(new File([Uint8Array.from(atob(png as string), (c) => c.charCodeAt(0))], name, { type: 'image/png' }))
    document.activeElement?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, { signal: of.pastes.signal })
}, [PNG, names] as const)

/** A picture is dropped on these words when nobody did anything for long: no browser says so soon after a look into the page. */
async function dropLater(page: Page, words: string) {
  await text(page).evaluate((at, [png, of]) => void setTimeout(() => {
    const line = [...at.querySelectorAll('.cm-line')].find((e) => e.textContent?.includes(of!))!
    const { x, y } = line.getBoundingClientRect()
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(atob(png!), (c) => c.charCodeAt(0))], 'dropped.png', { type: 'image/png' }))
    const how = { dataTransfer: data, clientX: x + 2, clientY: y + 4, bubbles: true, cancelable: true }
    for (const type of ['dragover', 'drop']) line.dispatchEvent(new DragEvent(type, how))
  }, 6500), [PNG, words])
  await alone(9000)
}

test('a pasted picture is saved beside the file and shown, in the text and in a cell', async ({ page }) => {
  const p = await loft.project(page, { 'docs/plan.md': PLAN })
  await p.open('docs/plan.md')
  await holds(page, ['My (1) shot #2.png'])
  await shown(page).locator('.cm-line', { hasText: 'Retry' }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('ControlOrMeta+v')
  const one = PLAN.replace('now.', 'now.\n![My (1) shot #2](images/My%20%281%29%20shot%20%232.png)')
  await expect.poll(() => p.disk('docs/plan.md')).toBe(one)
  const images = join(p.folder, 'docs/images')
  expect(readdirSync(images)).toEqual(['My (1) shot #2.png'])
  expect(readFileSync(join(images, 'My (1) shot #2.png')).toString('base64')).toBe(PNG)
  await expect(pictures(page)).toHaveCount(1)
  await expect.poll(() => pictures(page).evaluate((e: HTMLImageElement) => e.naturalWidth)).toBe(2)

  await holds(page, ['image.png'])
  await shown(page).getByText('second', { exact: true }).click()
  await page.keyboard.press('End')
  await page.keyboard.press('ControlOrMeta+v')
  await expect.poll(() => p.disk('docs/plan.md')).toBe(one.replace('second', 'second ![Pasted picture](images/pasted.png)'))
  await expect(ask(page)).toHaveCount(0)
  // The cell that one types in shows its text.
  await page.keyboard.press('Escape')
  await expect(pictures(page)).toHaveCount(2)

  await button(page, 'Reading').click()
  await expect(pictures(page)).toHaveCount(2)
})

test('agentloft asks for the second picture of a paste and for a dropped one; a no leaves nothing in the text', async ({ page }) => {
  test.setTimeout(90_000)
  const p = await loft.project(page, { 'plan.md': PLAN })
  await p.open('plan.md')
  await holds(page, ['one.png', 'two.png'])
  await shown(page).locator('.cm-line', { hasText: 'Retry' }).click()
  await page.keyboard.press('End')
  // The act of the click is over, and only the key's is left.
  await alone(6000)
  await page.keyboard.press('ControlOrMeta+v')
  // In WebKit a look at the window counts as one more act of the person's: nobody looks before the question is there.
  await alone(2500)
  await expect(ask(page)).toBeVisible()
  expect(p.disk('plan.md')).toBe(PLAN)
  await alone(1200)
  await ask(page).getByRole('button', { name: 'Save' }).click()
  const two = PLAN.replace('now.', 'now.\n![one](images/one.png)\n![two](images/two.png)')
  await expect.poll(() => p.disk('plan.md')).toBe(two)

  await dropLater(page, 'Plan')
  await expect(ask(page)).toBeVisible()
  await ask(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(ask(page)).toHaveCount(0)
  // Not asked again, so the page says why nothing comes.
  await dropLater(page, 'Plan')
  await expect(shown(page).getByText('Not saved: you said no to a picture before.')).toBeVisible()
  await expect(ask(page)).toHaveCount(0)
  expect(p.disk('plan.md')).toBe(two)
  expect(readdirSync(join(p.folder, 'images')).toSorted()).toEqual(['one.png', 'two.png'])
})
