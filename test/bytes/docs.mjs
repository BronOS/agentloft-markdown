// A file that is opened, shown in each mode, scrolled through and closed is the same file: not a byte of it changes, and nothing is handed
// to agentloft to save. Over every .md file of the agentloft checkout, and over texts that a careless editor would tidy up.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { AGENTLOFT } from '../../testkit/agentloft.mjs'
import { expect, test } from '../../testkit/page/test.mjs'

/** Files a test looks at, one after another in its page. */
const PART = 12

const TIDY = {
  'windows line ends': '# One\r\n\r\n| a | b |\r\n|---|---|\r\n| 1 | 2 |\r\n\r\n- [ ] do\r\n',
  'mixed line ends': '# One\r\ntwo\nthree\r\n\n> four\rfive\n',
  'no line end at the end': '# One\n\n- a\n- b',
  'only line ends': '\n\n\n',
  'nothing at all': '',
  'spaces at the ends of lines': 'one  \ntwo\t\n   \n* a\n*  b\n',
  'a table that is not lined up': '|a|b|\n|-|:-:|\n|1|\n|1|2|3|\n',
  'pieces that are not closed': '**bold *and `code\n\n```ts\nconst a = 1\n',
  'properties': '---\na: 1\n---\n\ntext\n',
  'properties that nobody lined up':
    '---  \r\na:   1  # one\r\n\r\n"b" :  [ x,y ,  "z" ]\nc: \'it\'\'s\'  \r\nd:\r\n-   e\n- f\t\n---\t\r\ntext\n',
  'properties that cannot be read': '---\na: [\nb\n---\n\ntext\n',
  'other letters': 'שלום **עולם**\n\nпривет 👩‍👩‍👧 é e\u0301\u200b\u00a0.\n',
}

const paths = execFileSync('git', ['ls-files', '-z', '*.md'], { cwd: AGENTLOFT, encoding: 'utf8' })
  .split('\0')
  .filter((p) => p && existsSync(join(AGENTLOFT, p)))
const many = Math.ceil(paths.length / PART)
const parts = Array.from({ length: many }, (_, i) => paths.filter((_, k) => k % many === i))

// More of a text is drawn at once: fewer steps.
test.use({ viewport: { width: 1000, height: 1400 } })

async function same(doc, name, text) {
  await doc.open(text, { name: name.split('/').at(-1) })
  const seen = await doc.page.evaluate(() => globalThis.stand.everywhere())
  for (const one of seen) expect(one, name).toBe(text.replace(/\r\n?/g, '\n'))
  expect(await doc.calls('edited'), name).toEqual([])
}

parts.forEach((part, i) => test(`agentloft’s documents, ${i + 1} of ${parts.length}`, async ({ doc }) => {
  test.setTimeout(90_000)
  for (const path of part) await same(doc, path, readFileSync(join(AGENTLOFT, path), 'utf8'))
}))

test('texts that nobody tidied up', async ({ doc }) => {
  for (const [name, text] of Object.entries(TIDY)) {
    await same(doc, `${name}.md`, text)
    // What is written back after an edit is the file with that edit alone: a letter typed and taken back again.
    // Below the handle of a column, when the text begins with a table.
    if (name.startsWith('properties')) await doc.at('text')
    else await doc.body.click({ position: { x: 100, y: 74 } })
    await doc.type('x')
    expect(await doc.edited(), name).toHaveLength(text.length + 1)
    await doc.press('Mod+z')
    expect(await doc.edited(), name).toBe(text)
  }
})
