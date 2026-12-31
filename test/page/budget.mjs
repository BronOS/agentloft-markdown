// The time a key takes in a file of 10,000 lines.
//
// Measured so that a slow computer passes and a slow page does not. What counts is the quickest of many keys: other programs make some of
// them slow, and hardly all. And it is held against the same keys in a short file with the same lines on the screen, one key here and one
// there: what a key does for the screen is in both, and what is left is the work that grows with the file.

import { expect, test } from '../../testkit/page/test.mjs'

/** Ten lines of what documents have. */
const PART = (i) => `## Part ${i}

Some **bold** words, \`code\` and a [link](docs/${i}.md) in part ${i}.
> [!NOTE] Said
> in part ${i}
- [ ] a task
\`\`\`ts
const n = ${i}
\`\`\`
`
const HEAD = (parts) => `---\nstatus: made up\n---\n# Folded\n${'\nWords under it.\n'.repeat(parts * 2)}\n# Shown\n\n`
const text = (parts) => HEAD(parts) + Array.from({ length: parts }, (_, i) => PART(i)).join('')
const [LONG, SHORT] = [750, 12]
/** The quickest key may take this many milliseconds more than in the short file: a third of a frame. It takes 1 to 2 more. */
const MORE = 5
const KEYS = 40

/** Types one letter after another at `words` and gives how long each took, until the page is laid out. */
const typed = (doc, words, count) => doc.page.evaluate(async ([w, n]) => {
  const v = await globalThis.stand.view()
  const times = []
  for (let i = 0; i < n; i++) {
    const at = v.state.doc.toString().indexOf(w) + w.length
    if (i === 0) {
      v.dispatch({ selection: { anchor: at }, scrollIntoView: true })
      v.measure()
    }
    const start = performance.now()
    v.dispatch({ changes: { from: at, insert: 'x' }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
    v.measure()
    void v.contentDOM.offsetHeight
    times.push(performance.now() - start)
    v.dispatch({ changes: { from: at, to: at + 1 }, selection: { anchor: at } })
    v.measure()
    // The parser and the page have their turn, as between two keys.
    await new Promise((r) => setTimeout(r))
  }
  return times
}, [words, count])

const PLACES = {
  'a paragraph': (i) => `docs/${i}.md) in part ${i}`,
  'a heading': (i) => `## Part ${i}`,
  'a block of code': (i) => `const n = ${i}`,
  'a callout': (i) => `> in part ${i}`,
}

test('a key in a file of 10,000 lines costs little more than in one of 100', async ({ doc, page, site }) => {
  test.setTimeout(60_000)
  const other = await page.context().newPage()
  const short = new doc.constructor(other, site, [])
  await doc.open(text(LONG))
  await short.open(text(SHORT))
  // By itself the parser stops 100,000 characters after the screen.
  await doc.parsed()
  // A folded part is looked at with each key, and this one is long too.
  for (const d of [doc, short]) await d.page.locator('.md-fold').first().click()
  for (const [where, words] of Object.entries(PLACES)) {
    const [long, base] = [[], []]
    for (let i = 0; i < 4; i++) {
      long.push(...await typed(doc, words(506), KEYS / 4))
      base.push(...await typed(short, words(6), KEYS / 4))
    }
    const [a, b] = [Math.min(...long), Math.min(...base)]
    expect(a - b, `${where}: ${a} ms, and ${b} ms in the short file`).toBeLessThan(MORE)
  }
})

test('a key in a cell of a file with 200 tables costs little more than in one with 3', async ({ doc, page, site }) => {
  test.setTimeout(60_000)
  const part = (i) => `## Part ${i}\n\n${'Some words in a line.\n\n'.repeat(21)}| a | b |\n|---|---|\n| one ${i} | two |\n| x | y |\n\n`
  const many = (n) => Array.from({ length: n }, (_, i) => part(i)).join('')
  const other = await page.context().newPage()
  const short = new doc.constructor(other, site, [])
  await doc.open(many(200))
  await short.open(many(3))
  await doc.parsed()
  /** Types letters into the cell, each as a key does it, and gives how long each took. */
  const cell = (d, words) => d.page.evaluate(async ([w, n]) => {
    const v = await globalThis.stand.view()
    const at = v.state.doc.toString().indexOf(w) + w.length
    v.focus()
    v.dispatch({ selection: { anchor: at }, scrollIntoView: true })
    v.measure()
    await new Promise((r) => setTimeout(r, 20))
    if (!document.activeElement?.closest('td')) throw new Error('the keys are not in the cell')
    const times = []
    for (let i = 0; i < n; i++) {
      const start = performance.now()
      document.execCommand('insertText', false, 'x')
      // The cell's editor hears of it in a microtask.
      await Promise.resolve()
      v.measure()
      void v.contentDOM.offsetHeight
      times.push(performance.now() - start)
      await new Promise((r) => setTimeout(r))
    }
    return times
  }, [words, KEYS / 4])
  const [long, base] = [[], []]
  for (let i = 0; i < 4; i++) {
    long.push(...await cell(doc, '| one 100'))
    base.push(...await cell(short, '| one 1'))
  }
  const [a, b] = [Math.min(...long), Math.min(...base)]
  expect((await doc.text()).match(/one 100x+/)?.[0]).toHaveLength('one 100'.length + KEYS)
  expect(a - b, `${a} ms, and ${b} ms in the short file`).toBeLessThan(MORE)
})
