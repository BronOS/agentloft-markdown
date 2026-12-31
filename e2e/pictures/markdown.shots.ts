// The plugin's screenshot: the running app with a made-up document, one of its cells open. Nothing in it may name this computer or its
// person.

import { join } from 'node:path'
import { PLUGIN } from '../../testkit/agentloft.mjs'
import { expect, ownSettings, shown, test } from '../agentloft.ts'
import { Loft } from '../markdown.ts'

const PLAN = `# A garden shed

A shed for the tools and the seeds. It should be **dry**, *cheap* and done before the frost.

> [!NOTE]
> The ground is wet in spring. Lay the stones **before** the wood comes.

## What to do

- [x] Choose the place
- [ ] Order the wood

## What it costs

| What | How many | Price |
| --- | ---: | ---: |
| Boards | 24 | 96 |
| Screws | 200 | 12 |

\`\`\`js
const prices = [96, 12]
const sum = prices.reduce((all, one) => all + one, 0)
\`\`\`
`

let loft: Loft
test.beforeAll(async () => { loft = await Loft.start() })
test.afterAll(async () => { await loft?.stop() })

test('Markdown', async ({ context, page }) => {
  await ownSettings(context, { scheme: 'light' })
  const p = await loft.project(page, { 'shed.md': PLAN })
  await p.open('shed.md')
  const cell = shown(page).locator('.md-table tr').nth(2).locator('td').first()
  await cell.click()
  await page.keyboard.press('End')
  await expect(shown(page).locator('.md-table td .cm-content:focus')).toBeVisible()
  // The mouse would leave a handle or a button lit.
  await page.mouse.move(0, 0)
  await page.evaluate(async () => void (await document.fonts.ready))
  await page.waitForTimeout(1000)
  await page.screenshot({ path: join(PLUGIN, 'screenshot.png') })
})
