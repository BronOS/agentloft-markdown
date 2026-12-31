// A Markdown file in a real window: it opens in this plugin, what is typed is saved, and how it is shown lasts as long as its tab.

import { button, Loft } from './markdown.ts'
import { expect, ownSettings, shown, test, text, topTab, type Page, type WebSocketRoute } from './agentloft.ts'

let loft: Loft
test.beforeAll(async () => { loft = await Loft.start() })
test.afterAll(async () => { await loft?.stop() })

const PLAN = '# Plan\n\nA **first** line.\n\n- [ ] one\n'
const NOTES = '# Notes\r\n\r\nWith the line ends of Windows.\r\n'
const pressed = (page: Page) => shown(page).locator('[data-to][aria-pressed=true]')

test('a file opens in Live, is typed in and saved, and is only read in Reading', async ({ page }) => {
  const p = await loft.project(page, { 'docs/plan.md': PLAN, 'docs/notes.markdown': NOTES })
  await p.open('docs/plan.md')
  await expect(pressed(page)).toHaveText('Live')
  await expect(shown(page).locator('.cm-lineNumbers')).toHaveCount(0)
  await shown(page).getByText('first').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' And more.')
  const typed = PLAN.replace('line.', 'line. And more.')
  await expect.poll(() => p.disk('docs/plan.md')).toBe(typed)

  // The key for Source reaches the page, and what is typed there is saved as well.
  await page.keyboard.press('ControlOrMeta+e')
  await expect(pressed(page)).toHaveText('Source')
  await expect(shown(page).locator('.cm-lineNumbers')).toBeVisible()
  await page.keyboard.type(' Still.')
  await expect.poll(() => p.disk('docs/plan.md')).toBe(typed.replace('more.', 'more. Still.'))
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => p.disk('docs/plan.md')).toBe(typed)

  await button(page, 'Reading').click()
  await expect(pressed(page)).toHaveText('Reading')
  await page.keyboard.type('nothing')
  // In Live again the keys are the text's: were one of those letters taken, it would be saved with this one.
  await button(page, 'Live').click()
  await page.keyboard.type('!')
  await expect.poll(() => p.disk('docs/plan.md')).toBe(typed.replace('more.', 'more.!'))

  await p.open('docs/notes.markdown')
  await shown(page).getByText('With the').click()
  await page.keyboard.press('End')
  await page.keyboard.type(' Kept.')
  await expect.poll(() => p.disk('docs/notes.markdown')).toBe(NOTES.replace('Windows.', 'Windows. Kept.'))
})

test('the key for Source works under the app’s ⌘ keys too', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  await ownSettings(page.context(), { preset: 'cmd' })
  await p.open('plan.md')
  await shown(page).getByText('first').click()
  await page.keyboard.press('ControlOrMeta+e')
  await expect(pressed(page)).toHaveText('Source')
  await page.keyboard.press('ControlOrMeta+e')
  await expect(pressed(page)).toHaveText('Live')
})

test('a file keeps its mode after a reconnect; a window loaded anew and the next file of a preview tab start in Live', async ({ page }) => {
  const sockets: WebSocketRoute[] = []
  await page.routeWebSocket('**/ws', (ws) => {
    ws.connectToServer()
    sockets.push(ws)
  })
  const p = await loft.project(page, { 'plan.md': PLAN, 'other.md': '# Other\n' })
  await p.open('plan.md', { keep: false })
  await button(page, 'Source').click()
  await expect(pressed(page)).toHaveText('Source')
  // A mark on this very page, so that the one after it is known to be another.
  const first = shown(page).locator('html')
  await first.evaluate((e) => e.setAttribute('data-first', ''))
  await sockets.at(-1)!.close({ code: 1012 })
  await expect(shown(page).locator('html:not([data-first])')).toBeAttached()
  await expect(pressed(page)).toHaveText('Source')
  await expect(shown(page).locator('.cm-lineNumbers')).toBeVisible()

  await page.reload()
  await expect(text(page)).toContainText('Plan')
  await expect(pressed(page)).toHaveText('Live')

  await button(page, 'Source').click()
  await expect(pressed(page)).toHaveText('Source')
  await p.open('other.md', { keep: false })
  await expect(topTab(page, 'plan.md')).toHaveCount(0)
  await expect(pressed(page)).toHaveText('Live')
})

test('in a dark window the boxes are dark too', async ({ page }) => {
  const p = await loft.project(page, { 'plan.md': PLAN })
  await p.open('plan.md')
  const scheme = () => shown(page).locator('.md-box input').evaluate((e) => getComputedStyle(e).colorScheme)
  for (const look of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: look })
    await expect.poll(scheme).toBe(look)
  }
})
