// Links and pictures in a real window: what agentloft makes of a click in the page, and what it gives and keeps back.

import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { button, Loft } from './markdown.ts'
import { expect, shown, test, text, topTab, type FrameLocator, type Page } from './agentloft.ts'

let loft: Loft
let site: Server
let web = ''
/** What anybody asked of the web. */
const asked: string[] = []
test.beforeAll(async () => {
  loft = await Loft.start()
  site = createServer((ask, answer) => {
    asked.push(ask.url ?? '')
    answer.setHeader('content-type', 'text/html').end('<title>A site</title><p>hello')
  })
  await new Promise<void>((up) => site.listen(0, '127.0.0.1', up))
  web = `http://localhost:${(site.address() as AddressInfo).port}/`
})
test.afterAll(async () => {
  site?.close()
  await loft?.stop()
})

/** 2 by 3 pixels. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEUlEQVR4nGP4z8DwH4QZYAwAR8oH+XHQpLUAAAAASUVORK5CYII=', 'base64')
const alone = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** A click as a hand makes it, by the mouse alone and as long as a hand's: WebKit tells the window of no shorter one, which then asks. */
async function click(page: Page, words: string, where: FrameLocator = shown(page)) {
  const at = where.locator('.md-link', { hasText: words }).first()
  await expect(at).toBeVisible()
  const box = (await at.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await alone(70)
  await page.mouse.up()
  // Who looks into the page right after makes one more act of it.
  await alone(300)
}
/** agentloft asks the person whether the page may open something. */
const question = (page: Page) => page.locator('.pnotices .pask')
const pages = async (p: Awaited<ReturnType<Loft['project']>>) => {
  const all = (await p.owner.call('state.sync', {})).pages ?? {}
  return Object.values(all).filter((g) => g.project === p.id).length
}

test('one click opens a file, from Live and from Reading, and nobody is asked', async ({ page }) => {
  const p = await loft.project(page, {
    'docs/plan.md': '# Plan\n\nSee [the notes](../notes/all%20of%20them.md#two) first.\n',
    'notes/all of them.md': '# Notes\n\n[Back](/docs/plan.md)\n',
  })
  await p.open('docs/plan.md')
  await click(page, 'the notes')
  await expect(topTab(page, 'all of them.md')).toHaveAttribute('aria-selected', 'true')
  await expect(text(page)).toContainText('Notes')
  await button(page, 'Reading').click()
  await click(page, 'Back')
  await expect(topTab(page, 'plan.md')).toHaveAttribute('aria-selected', 'true')
  await expect(question(page)).toHaveCount(0)
})

test('with ⌘ it opens beside the file; a web address opens in the Browser, and is asked for by that click alone', async ({ page }) => {
  const p = await loft.project(page, {
    'plan.md': `# Plan\n\nSee [notes](notes.md) and [the site](${web}page), ![shot](${web}shot.png)\n`,
    'notes.md': '# Notes\n',
  })
  const { id } = await p.open('plan.md')
  await expect(button(page, `shot ${web}shot.png`)).toBeVisible()
  await alone(500)
  expect(asked).toEqual([])
  await page.keyboard.down('ControlOrMeta')
  await click(page, 'notes')
  await page.keyboard.up('ControlOrMeta')
  await expect(page.locator('.vframe[data-file]:not([hidden])')).toHaveCount(2)
  const plan = page.locator(`.vframe[data-file="${id}"] iframe`).contentFrame()
  expect(await pages(p)).toBe(0)
  await click(page, 'the site', plan)
  await expect.poll(() => pages(p)).toBe(1)
  await expect.poll(() => asked).toContain('/page')
  expect(asked).not.toContain('/shot.png')
  await expect(question(page)).toHaveCount(0)
})

test('a link to no file: “Make” brings agentloft’s own question, and its yes makes an empty file', async ({ page }) => {
  const p = await loft.project(page, { 'docs/plan.md': '# Plan\n\nSee [the way back](new.md).\n' })
  await p.open('docs/plan.md')
  await expect(shown(page).locator('.md-gone')).toHaveText('the way back')
  await click(page, 'the way back')
  const make = shown(page).getByRole('menuitem', { name: 'Make new.md' })
  await expect(make).toBeFocused()
  expect(readdirSync(join(p.folder, 'docs'))).toEqual(['plan.md'])
  const box = (await make.boundingBox())!
  await page.mouse.move(box.x + 40, box.y + box.height / 2)
  await page.mouse.down()
  await alone(70)
  await page.mouse.up()
  const ask = page.getByRole('dialog', { name: 'There is no docs/new.md. Make it?' })
  await expect(ask).toBeVisible()
  await expect(question(page)).toHaveCount(0)
  // A yes is taken a moment after the question came.
  await alone(1200)
  await ask.getByRole('button', { name: /^Make/ }).click()
  await expect(topTab(page, 'new.md')).toHaveAttribute('aria-selected', 'true')
  expect(p.disk('docs/new.md')).toBe('')
  await topTab(page, 'plan.md').click()
  await expect(shown(page).locator('.md-link')).toHaveText('the way back')
  await expect(shown(page).locator('.md-gone')).toHaveCount(0)
})

test('pictures near the file are drawn; one outside of the project is not there', async ({ page }) => {
  const p = await loft.project(page, {
    'docs/plan.md':
      '# Plan\n\n![One](pictures/a%20b.png)\n\n![Two](/docs/pictures/a%20b.png)\n\n![Out](../../../out.png)\n\n![Text](plan.md)\n',
    'docs/pictures/a b.png': PNG,
  })
  await p.open('docs/plan.md')
  for (const name of ['One', 'Two']) {
    const image = shown(page).getByRole('img', { name, exact: true })
    await expect(image).toBeVisible()
    expect(await image.evaluate((i) => (i as HTMLImageElement).naturalHeight)).toBe(3)
  }
  await expect(shown(page).locator('.md-picture', { hasText: 'Out' })).toContainText('../../../out.png is not there')
  await expect(shown(page).locator('.md-picture', { hasText: 'Text' })).toContainText('plan.md cannot be shown here')
})
