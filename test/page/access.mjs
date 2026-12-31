// The page for everybody: in each theme, in the system's own colours, in a narrow panel, with larger letters, by the keys alone and
// without motion. One document has everything that the page draws.

import { expect, test } from '../../testkit/page/test.mjs'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg=='
const ALL = `---
title: Everything
tags: [one, two]
effort: 3
updated: 2026-12-29
reviewed: false
ticket: https://tracker.example.com/HARB-214
empty:
release:
  version: 2.4
---

# The queue forgets

Some **bold**, *italic*, ~~struck~~, \`code\` and [a link](docs/there.md), [a missing one](docs/missing.md), https://x.example.

- one
  - nested
- [ ] a task to do
- [x] a task that is done

1. first

> A quote
> > and one in it

> [!NOTE] Said
> With a [link](docs/there.md) and \`code\`.

> [!TIP]
> A tip.

> [!IMPORTANT]
> Words.

> [!WARNING]
> Words.

> [!CAUTION]
> Words.

## Code

\`\`\`ts
// what it does
const answer: number = 42
export function send(to: string) { return "sent " + to }
\`\`\`

| Choice | Work |
|---|---|
| **Keep** \`it\` | 1 day |
| [Move it](docs/there.md) | ~~3~~ days |

| A wide one | with many | columns that | hold many words | so that it | has to be | scrolled | sideways |
|---|---|---|---|---|---|---|---|
| one two three | four five six | seven eight | nine ten eleven | twelve | thirteen | fourteen | fifteen |

![A picture](images/there.png)

![Not there](images/missing.png)

![From the web](https://x.example/a.png)

---

## Folded

This part is folded.

## The end

Words with a <b>tag</b>.
`
const GIVEN = { files: ['docs/there.md', 'images/there.png'], pictures: { 'images/there.png': PNG } }
const open = async (doc, given = {}) => {
  await doc.open(ALL, { ...GIVEN, ...given })
  await doc.notes([{ id: 1, number: 1, line: 15, column: 5, endLine: 15, endColumn: 13, quote: '**bold**', text: 'x' }])
}
const pop = (doc) => doc.page.locator('.md-pop')
/** Into the first cell, and the menu of its column by the keys. */
const cell = async (doc) => {
  // Only what is on the screen is there.
  await doc.page.evaluate(async () => {
    const v = await globalThis.stand.view()
    const { EditorView } = (await import('/sdk/1/editor.js')).view
    v.dispatch({ effects: EditorView.scrollIntoView(v.state.doc.toString().indexOf('|---'), { y: 'center' }) })
  })
  await doc.drawn()
  await doc.page.locator('.md-table td').first().click()
  await expect(doc.page.locator('.md-table .md-on .cm-content')).toBeFocused()
}
const menu = async (doc) => {
  await doc.press('Mod+/')
  await expect(doc.page.locator('.md-ch:focus')).toHaveCount(1)
  await doc.press('Enter')
  await expect(pop(doc)).toBeVisible()
}

/** In the page: the words and signs that stand out too little from what is behind them, each with how much they do. */
const faint = () => {
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const known = new Map()
  const rgba = (colour) => {
    if (!known.has(colour)) {
      paint.clearRect(0, 0, 1, 1)
      paint.fillStyle = colour
      paint.fillRect(0, 0, 1, 1)
      const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data
      known.set(colour, [r, g, b, a / 255])
    }
    return known.get(colour)
  }
  const over = ([r, g, b, a], under) => [r, g, b].map((v, i) => v * a + under[i] * (1 - a))
  const light = (c) => c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0)
  const contrast = (a, b) => {
    const [x, y] = [light(a), light(b)].toSorted((p, q) => q - p)
    return (x + 0.05) / (y + 0.05)
  }
  /** What is behind an element, from the page on up, with the boxes that lines draw behind themselves. */
  const behind = (e) => {
    const all = []
    for (let up = e; up !== null; up = up.parentElement) {
      const boxes = ['::after', '::before'].map((p) => getComputedStyle(up, p))
        .filter((s) => s.content !== 'none' && s.position === 'absolute' && Number(s.zIndex) < 0)
      all.push(...boxes.map((s) => s.backgroundColor), getComputedStyle(up).backgroundColor)
    }
    return all.toReversed().reduce((under, c) => over(rgba(c), under), [255, 255, 255])
  }
  const shown = (e) => {
    const { visibility, fontSize } = getComputedStyle(e)
    const { width, height } = e.getBoundingClientRect()
    if (width === 0 || height === 0 || visibility !== 'visible' || parseFloat(fontSize) < 5) return false
    for (let up = e; up !== null; up = up.parentElement) if (getComputedStyle(up).opacity === '0') return false
    return e.closest(':disabled, [aria-disabled=true]') === null
  }
  const out = new Set()
  let count = 0
  const look = (e, colour, least, words) => {
    const back = behind(e)
    const is = contrast(over(rgba(colour), back), back)
    count++
    if (is < least) out.add(`${is.toFixed(2)} ${words} (${e.tagName.toLowerCase()} ${e.getAttribute('class') ?? ''})`)
  }
  for (const e of document.body.querySelectorAll('*')) {
    if (!shown(e)) continue
    const { color } = getComputedStyle(e)
    const words = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join('').trim()
    if (words !== '') look(e, color, 4.5, words.slice(0, 30))
    if (e.tagName === 'svg') look(e, color, 3, 'a sign')
    for (const s of ['::before', '::after'].map((p) => getComputedStyle(e, p))) {
      if (/^"[^"]*[^"\s]/.test(s.content) && s.visibility === 'visible' && !(Number(s.zIndex) < 0)) {
        look(e, s.color, /\p{L}/u.test(s.content) ? 4.5 : 3, s.content)
      }
    }
  }
  return { faint: [...out], count }
}
/** Nothing is faint in any theme, whether it is light or dark. */
const isClear = async (doc, what, least = 10) => {
  for (const theme of ['hearth', 'sage']) {
    for (const scheme of ['light', 'dark']) {
      await doc.page.evaluate(([t, s]) => Object.assign(document.documentElement.dataset, { theme: t, scheme: s }), [theme, scheme])
      const is = await doc.page.evaluate(faint)
      expect(is.faint, `${what}, ${theme}, ${scheme}`).toEqual([])
      expect(is.count).toBeGreaterThan(least)
    }
  }
}

test('words stand out 4.5 to 1 and signs 3 to 1, in both themes, light and dark, in each mode', async ({ doc, page }) => {
  await page.setViewportSize({ width: 1000, height: 2400 })
  await open(doc)
  await doc.at('bold')
  await isClear(doc, 'Live', 60)
  await doc.mode('Source')
  await isClear(doc, 'Source', 60)
  await doc.mode('Reading')
  await isClear(doc, 'Reading', 60)
})

test('and in all that comes up: the bar, the menu, the outline, the handles, their menus, a notice', async ({ doc, page }) => {
  await page.setViewportSize({ width: 1000, height: 2400 })
  await open(doc)
  await doc.at('bold', { select: true })
  await expect(page.locator('.md-bar')).toBeVisible()
  await expect(page.locator('.md-bar [aria-pressed=true]')).toHaveCount(1)
  await isClear(doc, 'the bar')
  await page.locator('#outline').click()
  await expect(page.locator('#headings')).toBeVisible()
  await isClear(doc, 'the outline')
  await doc.press('Escape')
  await cell(doc)
  await isClear(doc, 'the handles')
  await menu(doc)
  await isClear(doc, 'a menu')
  await doc.press('Escape')
  // The properties: the menu of a row, what does not fit, the names for a new one, and what cannot be read.
  // A menu closes when the text is scrolled, so that comes first.
  await doc.scrollTo(0)
  await page.locator('.md-pr .md-type').first().click()
  await expect(page.getByRole('menuitemradio', { name: /^Date and time/ })).toBeVisible()
  await isClear(doc, 'the menu of a property')
  await page.getByRole('menuitemradio', { name: /^Date and time/ }).click()
  await expect(page.locator('.md-say')).toBeVisible()
  await isClear(doc, 'what does not fit')
  await page.getByRole('button', { name: 'Add property' }).click()
  await expect(page.locator('#md-names')).toBeVisible()
  await isClear(doc, 'the names')
  await doc.press('Escape')
  await page.locator('.md-pr .md-type').first().click()
  await page.getByRole('menuitem', { name: /^Delete/ }).click()
  await expect(page.locator('#md-toast')).toContainText('Deleted')
  await isClear(doc, 'a word below')
  await doc.disk('---\na: [\n---\nWords\n')
  await expect(page.locator('.md-broken')).toBeVisible()
  await isClear(doc, 'what cannot be read', 5)
  await doc.open('One\n\n')
  await doc.at('One')
  await doc.press('Mod+End')
  await isClear(doc, 'the hint', 5)
  await doc.type('/')
  await expect(page.locator('#md-add')).toBeVisible()
  await isClear(doc, 'the menu of /')
  await doc.open(`| a | b |\n|---|---|\n${'| c | d |\n'.repeat(3000)}`)
  await expect(page.locator('.why')).toBeVisible()
  await isClear(doc, 'the notice')
})

test('in the colours of the system nothing is said by a background or a shadow alone', async ({ doc, page }) => {
  await page.emulateMedia({ forcedColors: 'active' })
  await open(doc)
  const outline = (at) => at.evaluate((e) => {
    const s = getComputedStyle(e)
    return s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth)
  })
  expect(await outline(page.locator('.seg [aria-pressed=true]'))).toBe(2)
  expect(await outline(doc.body.locator('.md-code').first())).toBe(1)
  // The bars of quotes are gradients, which the system takes away: they are drawn once more, in its colours.
  const bars = await doc.body.locator('.md-quote', { hasText: 'and one in it' })
    .evaluate((e) => getComputedStyle(e, '::before').backgroundImage)
  expect(bars.match(/linear-gradient/g)).toHaveLength(2)
  await page.getByRole('textbox', { name: 'title', exact: true }).click()
  expect(await outline(page.locator('.md-pr :focus'))).toBeGreaterThanOrEqual(1)
  await cell(doc)
  expect(await outline(page.locator('.md-table .md-on'))).toBe(2)
  await menu(doc)
  expect(await outline(pop(doc).locator('.al-mi:focus'))).toBe(2)
})

/** What reaches over the right or left edge of the page, but for what scrolls in a box of its own or is cut with a `…`. */
const wide = () => [...document.querySelectorAll('#page *')].filter((e) => {
  const { left, right, width } = e.getBoundingClientRect()
  if (width === 0 || (left >= 0 && right <= innerWidth) || getComputedStyle(e).visibility !== 'visible') return false
  for (let up = e; up !== null; up = up.parentElement) if (getComputedStyle(up).opacity === '0') return false
  return e.closest('.md-scroll, .md-hands, .cm-layer') === null
}).map((e) => `${e.tagName} ${e.className}`)

test('in a panel of 320 pixels nothing is cut off, also when it is zoomed four times and with letters far apart', async ({ doc, page }) => {
  // As much as one sees of a page of 1280 by 1024 at four times its size.
  await page.setViewportSize({ width: 320, height: 256 })
  await open(doc)
  const check = async (what) => {
    for (const mode of ['Live', 'Source', 'Reading']) {
      await doc.mode(mode)
      await doc.drawn()
      const { scroll, client } = await doc.scroller.evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }))
      expect(scroll, `${what}, ${mode}`).toBe(client)
      expect(await page.evaluate(wide), `${what}, ${mode}`).toEqual([])
      const box = await page.locator('#tools').boundingBox()
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.height).toBeLessThan(40)
    }
    await doc.mode('Live')
  }
  await check('as it is')
  await doc.at('bold', { select: true })
  await expect(page.locator('.md-bar')).toBeInViewport({ ratio: 1 })
  await page.locator('#outline').click()
  await expect(page.locator('#headings')).toBeInViewport({ ratio: 1 })
  await doc.press('Escape')
  await cell(doc)
  await menu(doc)
  await expect(pop(doc)).toBeInViewport({ ratio: 1 })
  await doc.press('Escape')
  // What a person's own stylesheet may ask for (WCAG 1.4.12).
  await page.evaluate(async () => {
    const own = new CSSStyleSheet()
    own.replaceSync('#page * { letter-spacing: .12em !important; word-spacing: .16em !important }')
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, own]
    ;(await globalThis.stand.view()).requestMeasure()
  })
  expect(await doc.body.evaluate((e) => parseFloat(getComputedStyle(e).letterSpacing))).toBeGreaterThan(1)
  await check('far apart')
})

/** What has the keys: its name, and how thick the ring around it is and how much it stands out. */
const on = (doc) => doc.page.evaluate(() => {
  const e = document.activeElement
  if (e === null || e === document.body) return null
  const s = getComputedStyle(e)
  const name = e.getAttribute('aria-label') ?? (e.labels?.[0]?.textContent || e.textContent.trim())
  return { name, ring: s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth), text: e.isContentEditable, seen: s.opacity !== '0' }
})

test('Tab goes to everything in Reading, each with a name and a ring, and out again', async ({ doc, page }) => {
  await page.setViewportSize({ width: 1000, height: 2400 })
  await open(doc)
  await doc.mode('Reading')
  // By a key, since one that is focused after a click shows no ring.
  await page.locator('[data-to=source]').focus()
  await doc.press('Shift+Tab')
  const names = []
  for (let i = 0; i < 60; i++) {
    const is = await on(doc)
    if (is === null) break
    if (!is.text && !(is.name === 'plan.md: text')) {
      expect(is.name, `after ${names.at(-1)}`).not.toBe('')
      expect(is, is.name).toMatchObject({ ring: 2, seen: true })
    }
    names.push(is.name)
    await doc.press('Tab')
  }
  expect(await on(doc)).toBe(null)
  for (const name of ['Live', 'Source', 'Reading', 'Outline', 'Properties', 'Fold this part', 'a link', 'a missing one',
    'a task to do', 'Copy', 'Move it', 'Open in the Browser']) expect(names).toContain(name)
})

test('Tab goes through the properties in Live, each with a name and a ring, and into the text', async ({ doc, page }) => {
  await page.setViewportSize({ width: 1000, height: 2400 })
  await open(doc)
  await page.locator('#outline').focus()
  const names = []
  for (let i = 0; i < 60; i++) {
    await doc.press('Tab')
    const is = await on(doc)
    if (is.text) break
    expect(is.name, `after ${names.at(-1)}`).not.toBe('')
    expect(is.seen, is.name).toBe(true)
    // A field shows by its own box that it has the keys.
    const box = await page.evaluate(() => {
      const { boxShadow, backgroundColor } = getComputedStyle(document.activeElement)
      const chips = document.activeElement.closest('.md-chips')
      return boxShadow !== 'none' || backgroundColor !== 'rgba(0, 0, 0, 0)' || chips !== null
    })
    expect(is.ring > 0 || box, `${is.name} after ${names.at(-1)}`).toBe(true)
    names.push(is.name)
  }
  expect(await doc.body.evaluate((e) => e === document.activeElement)).toBe(true)
  // The icons, the crosses and the pen are for the arrows, as in a toolbar.
  for (const name of ['Properties', 'Name of title', 'title', 'Name of tags', 'Add to tags', 'effort', 'updated', 'reviewed',
    'tracker.example.com/HARB-214', 'release, as written', 'Add property']) expect(names).toContain(name)
  expect(await doc.edited()).toBe(null)
})

test('the switch, the outline and the find bar by the keys alone', async ({ doc, page }) => {
  await open(doc)
  await page.locator('[data-to=live]').focus()
  await doc.press('Tab', 'Tab', 'Space')
  await expect(page.locator('[data-to=reading]')).toHaveAttribute('aria-pressed', 'true')
  // Who pressed it with a key stays on it.
  expect((await on(doc)).name).toBe('Reading')
  await doc.press('Shift+Tab', 'Shift+Tab', 'Enter')
  await expect(page.locator('[data-to=live]')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('#outline').focus()
  await doc.press('Enter')
  await expect(page.locator('#headings .al-mi:focus')).toHaveCount(1)
  await doc.press('Escape')
  await expect(page.locator('#outline')).toBeFocused()
  // Also from here it is the text that is looked through, and not only what is on the screen.
  await doc.press('Mod+f')
  await expect(page.locator('.cm-panels-top input').first()).toBeFocused()
  await doc.press('Escape')
  await expect(doc.body).toBeFocused()
})

test('no key is a trap: from the text and from a cell Escape and then Tab go on', async ({ doc, page }) => {
  await doc.open('One\n\n| a | b |\n|---|---|\n| c | d |\n')
  await doc.at('One')
  // Tab is typed in the text.
  await doc.press('Escape', 'Shift+Tab')
  await expect(page.locator('#outline')).toBeFocused()
  await doc.at('One')
  await doc.press('Escape', 'Tab')
  expect(await doc.body.evaluate((e) => e.contains(document.activeElement))).toBe(false)
  expect(await doc.text()).toContain('One\n\n| a')
  await cell(doc)
  await doc.press('Escape')
  await expect(doc.body).toBeFocused()
  await doc.press('Escape', 'Shift+Tab')
  await expect(page.locator('#outline')).toBeFocused()
})

test('with less motion nothing moves by itself', async ({ doc, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(doc)
  await cell(doc)
  await menu(doc)
  const moves = await page.evaluate(() => [...document.querySelectorAll('body *')].flatMap((e) => ['', '::before',
    '::after'].flatMap((p) => {
    const s = getComputedStyle(e, p || null)
    const longest = Math.max(...s.transitionDuration.split(',').map(parseFloat))
    // One that only waits before it is seen does not move.
    const animated = s.animationName !== 'none' && !/^(?:md-late|cm-blink2?)$/.test(s.animationName)
    return longest > 0.01 || animated ? [`${e.tagName} ${e.getAttribute('class')} ${s.transitionProperty} ${s.animationName}`] : []
  })))
  expect([...new Set(moves)]).toEqual([])
})

test('an empty line says what one can do there, and nothing moves by it', async ({ doc, page }) => {
  await doc.open('One\n\n\n\nTwo\n\n```\n\n```\n')
  const two = doc.body.locator('.cm-line', { hasText: 'Two' })
  const hint = page.locator('.md-hint')
  const before = await two.boundingBox()
  await doc.at('One')
  await expect(hint).toHaveCount(0)
  await doc.press('ArrowDown')
  await expect(hint).toHaveCount(1)
  expect(await hint.evaluate((e) => getComputedStyle(e, '::after').content)).toContain('Type / to add')
  expect(await two.boundingBox()).toEqual(before)
  // It stands on its line, and not below it.
  const at = await hint.evaluate((e) => parseFloat(getComputedStyle(e, '::after').top))
  expect(at).toBe(0)
  await doc.type('x')
  await expect(hint).toHaveCount(0)
  await doc.press('Backspace')
  await expect(hint).toHaveCount(1)
  // Not in code, and not where nobody can type.
  await doc.at('\n```\n', { after: false })
  await doc.press('ArrowDown', 'ArrowDown')
  await expect(hint).toHaveCount(0)
  await doc.at('\n\nTwo')
  await expect(hint).toHaveCount(1)
  await doc.mode('Reading')
  await expect(hint).toHaveCount(0)
})
