// Brackets, quotes and backticks that close by themselves, typed key by key: in the text, in Source and in a cell.

import { expect, test } from '../../testkit/page/test.mjs'

const TABLE = '| a | b |\n|---|---|\n| one two | d |\n'
const cell = (doc, r, c) => doc.page.locator('.md-table').first().locator('tr').nth(r).locator('th, td').nth(c)
const is = (doc, text) => expect.poll(doc.text).toBe(text)

/** Where one types: opens it with `words`, the caret behind them, and says what the file is with other words there. */
const PLACES = {
  Live: async (doc, words) => {
    await doc.open(`${words}\n\nEnd\n`)
    await doc.at(words, { after: true })
    return (now) => `${now}\n\nEnd\n`
  },
  Source: async (doc, words) => {
    await doc.open(`${words}\n\nEnd\n`)
    await doc.mode('Source')
    await doc.at(words, { after: true })
    return (now) => `${now}\n\nEnd\n`
  },
  'a cell': async (doc, words) => {
    await doc.open(`| a | b |\n|---|---|\n| ${words} | d |\n`)
    await cell(doc, 1, 0).click()
    await doc.press('End')
    return (now) => `| a | b |\n|---|---|\n| ${now} | d |\n`
  },
}

for (const [name, open] of Object.entries(PLACES)) {
  test(`a pair in ${name}: it comes, is stepped over, and goes as one`, async ({ doc }) => {
    const text = await open(doc, 'Words —')
    for (const [a, b] of ['()', '[]', '{}', '""', "''", '``']) {
      await doc.type(` ${a}`)
      await is(doc, text(`Words — ${a}${b}`))
      await doc.type(`x y${b}`)
      await is(doc, text(`Words — ${a}x y${b}`))
      // The caret is behind it.
      await doc.type('.')
      await is(doc, text(`Words — ${a}x y${b}.`))
      for (let n = 0; n < 7; n++) await doc.press('Backspace')
      await is(doc, text('Words —'))
      await doc.type(` ${a}`)
      await doc.press('Backspace')
      await is(doc, text('Words — '))
      await doc.press('Backspace')
    }
    await is(doc, text('Words —'))
  })

  test(`a pair in ${name} goes around what is selected, which stays selected`, async ({ doc }) => {
    const text = await open(doc, 'Words two')
    for (const [a, b] of ['()', '[]', '{}', '""', "''", '``']) {
      await doc.press('End', 'Shift+ArrowLeft', 'Shift+ArrowLeft', 'Shift+ArrowLeft')
      await doc.type(a)
      await is(doc, text(`Words ${a}two${b}`))
      const [from, to] = await doc.caret()
      expect((await doc.text()).slice(from, to)).toBe('two')
      await doc.press('Mod+z')
      await is(doc, text('Words two'))
    }
    await doc.press('End', 'Shift+ArrowLeft', 'Shift+ArrowLeft', 'Shift+ArrowLeft')
    await doc.type('(["')
    await is(doc, text('Words (["two"])'))
  })

  test(`an apostrophe and what stands before a word have no pair in ${name}`, async ({ doc }) => {
    for (const words of ["don't", "the boys' and", '5" and 6', "**x**'s y", '\\` x']) {
      const text = await open(doc, 'Words')
      await doc.type(` ${words}`)
      await is(doc, text(`Words ${words}`))
    }
    for (const sign of ['"', "'", '`', '(', '[', '{']) {
      const text = await open(doc, 'Words')
      await doc.press('Home')
      await doc.type(sign)
      await is(doc, text(`${sign}Words`))
    }
    // A line that begins with a quote has others like it.
    const text = await open(doc, 'Said')
    await doc.press('Home', 'Shift+End')
    await doc.press('Backspace')
    await doc.type('"One" and "')
    await is(doc, text('"One" and ""'))
    await doc.type('two" and `a` or `')
    await is(doc, text('"One" and "two" and `a` or ``'))
  })

  test(`links, pictures and marks are typed as ever in ${name}`, async ({ doc }) => {
    for (const words of ['[words](address)', '![](a.png)', '![a](<a b.png>)', '**b** *i* _u_ __v__', '[a](b "c")',
      '(a [b] {c} "d" \'e\' `f`)', '`a(b)`', '[[x]]', '[^1]', '``']) {
      const text = await open(doc, 'Words')
      await doc.type(` ${words}`)
      await is(doc, text(`Words ${words}`))
    }
    const text = await open(doc, 'Words')
    for (const sign of ['*', '_', '**', '~']) {
      await doc.type(` ${sign}`)
      await is(doc, text(`Words ${sign}`))
      for (let n = 0; n <= sign.length; n++) await doc.press('Backspace')
    }
  })

  test(`one undo in ${name} takes the pair and leaves what was before it`, async ({ doc }) => {
    for (const [sign, all] of [['(', '()'], ['"', '""'], ['`', '``']]) {
      const text = await open(doc, 'Words')
      await doc.type(` then ${sign}`)
      await is(doc, text(`Words then ${all}`))
      await doc.press('Mod+z')
      await is(doc, text('Words then '))
      await doc.press('Mod+Shift+z')
      await is(doc, text(`Words then ${all}`))
      await doc.press('Mod+z', 'Mod+z')
      await is(doc, text('Words'))
    }
  })

  test(`⌘B and ⌘K beside a pair in ${name}`, async ({ doc }) => {
    let text = await open(doc, 'Words')
    await doc.type(' (')
    await doc.press('Mod+b')
    await is(doc, text('Words (****)'))
    await doc.type('"x"')
    await is(doc, text('Words (**"x"**)'))
    text = await open(doc, 'Words')
    await doc.type(' (')
    await doc.press('Mod+k')
    await is(doc, text('Words ([words](address))'))
    await doc.type('x')
    await is(doc, text('Words ([words](x))'))
  })
}

for (const mode of ['Live', 'Source']) {
  const start = async (doc, text = '') => {
    await doc.open(text)
    if (mode === 'Source') await doc.mode(mode)
    await doc.at('')
    await doc.press('Mod+End')
  }

  test(`boxes, callouts and a header row are typed as ever in ${mode}`, async ({ doc }) => {
    for (const words of ['- [ ] do', '- [x] done', '1. [ ] do', '> [!NOTE]', '> [!NOTE] It is']) {
      await start(doc)
      await doc.type(words)
      await is(doc, words)
    }
    await start(doc)
    await doc.type('- [ ] do')
    await doc.press('Enter')
    await doc.type('(more)')
    await is(doc, '- [ ] do\n- [ ] (more)')
    await start(doc)
    await doc.type('| Name (a) | "Work" |')
    await is(doc, '| Name (a) | "Work" |')
    await doc.press('Enter')
    await doc.type('x')
    await is(doc, mode === 'Live' ? '| Name (a) | "Work" |\n|---|---|\n| x |  |' : '| Name (a) | "Work" |\nx')
  })

  test(`three backticks bring the fence that ends the block, in ${mode}`, async ({ doc }) => {
    for (const [lead, below] of [['', ''], ['- ', '  '], ['1. ', '   '], ['> ', '> '], ['> - ', '>   ']]) {
      await start(doc)
      await doc.type(`${lead}\`\`\``)
      await is(doc, `${lead}\`\`\`\n${below}\`\`\``)
      await doc.type('js')
      await doc.press('Enter')
      await doc.type('f(1)')
      await is(doc, `${lead}\`\`\`js\n${below}f(1)\n${below}\`\`\``)
      await doc.press('Enter')
      await doc.type('g')
      await is(doc, `${lead}\`\`\`js\n${below}f(1)\n${below}g\n${below}\`\`\``)
    }
    // One undo, and the three are gone too.
    await start(doc, 'Words\n\n')
    await doc.type('```')
    await is(doc, 'Words\n\n```\n```')
    await doc.press('Mod+z')
    await is(doc, 'Words\n\n')
  })

  test(`a fence that ends a block, and backticks beside words, bring none in ${mode}`, async ({ doc }) => {
    for (const above of ['```\ncode\n', '```js\nlet a\n', '```python\na = 1\n', '~~~\ncode\n', '> ```js\n> a\n> ', '- ```\n  a\n  ']) {
      await start(doc, above)
      await doc.type('```')
      await is(doc, `${above}\`\`\``)
    }
    await start(doc, 'Words ')
    await doc.type('```')
    await is(doc, 'Words ```')
    // Nor in the properties.
    await start(doc, '---\na: 1\n\n---\n')
    await doc.at('\n\n---', { after: false })
    await doc.press('ArrowDown')
    await doc.type('```')
    await is(doc, '---\na: 1\n```\n---\n')
  })

  test(`in code its language says what pairs, in ${mode}`, async ({ doc }) => {
    await start(doc)
    await doc.type('```js')
    await doc.press('Enter')
    await doc.type('f("a", [1], {b: \'c\'})')
    await is(doc, '```js\nf("a", [1], {b: \'c\'})\n```')
    await doc.type(' (')
    await is(doc, '```js\nf("a", [1], {b: \'c\'}) ()\n```')
    await doc.press('Backspace', 'Backspace')
    await is(doc, '```js\nf("a", [1], {b: \'c\'})\n```')
  })
}

test('the `/` menu and what it adds, with a pair', async ({ doc }) => {
  await doc.open('\n')
  await doc.at('')
  await doc.type('/check')
  await doc.press('Enter')
  await doc.type('(a) "b"')
  await is(doc, '- [ ] (a) "b"\n')
  await doc.press('Enter', 'Enter')
  await doc.type('# (')
  await doc.press('Backspace')
  await is(doc, '- [ ] (a) "b"\n\n# \n')
  await doc.press('Backspace')
  await is(doc, '- [ ] (a) "b"\n\n\n')
})

test('Tab in a list and Enter at the end of a pair do what they did', async ({ doc }) => {
  await doc.open('- one\n- \n')
  await doc.at('- \n')
  await doc.press('End')
  await doc.type('(')
  await doc.press('Tab')
  await is(doc, '- one\n  - ()\n')
  await doc.type('x)')
  await doc.press('Enter')
  await is(doc, '- one\n  - (x)\n  - \n')
})

test('a pipe in a pair in a cell, and Tab and Enter there', async ({ doc }) => {
  await doc.open(TABLE)
  await cell(doc, 1, 0).click()
  await doc.press('End')
  await doc.type(' (a|b) `c|')
  await is(doc, TABLE.replace('one two', 'one two (a\\|b) `c\\|`'))
  await doc.press('Backspace', 'Backspace')
  await is(doc, TABLE.replace('one two', 'one two (a\\|b) ``'))
  await doc.press('Backspace')
  await doc.type('[')
  await doc.press('Tab')
  await doc.type('"')
  await is(doc, TABLE.replace('one two', 'one two (a\\|b) []').replace('| d |', '| "d" |'))
  await doc.press('Enter')
  await doc.type('{x')
  await is(doc, `${TABLE.replace('one two', 'one two (a\\|b) []').replace('| d |', '| "d" |')}|  | {x} |\n`)
  // Undo is the document's, a step at a time.
  await doc.press('Mod+z')
  await is(doc, `${TABLE.replace('one two', 'one two (a\\|b) []').replace('| d |', '| "d" |')}|  |  |\n`)
})

test('a pair around a table that is selected leaves it a table', async ({ doc }) => {
  await doc.open(`One\n\n${TABLE}\nTwo`)
  await doc.at('One')
  await doc.press('Mod+a')
  await doc.type('(')
  await is(doc, `(One\n\n${TABLE}\nTwo)`)
  await doc.open(`One\n\n${TABLE}\nTwo`)
  await doc.at(TABLE.trimEnd(), { select: true })
  await doc.type('(')
  await is(doc, `One\n\n(\n\n${TABLE}\n)\n\nTwo`)
  await doc.press('Mod+z')
  await is(doc, `One\n\n${TABLE}\nTwo`)
})

test('nothing pairs in Reading or in a file that is only read', async ({ doc }) => {
  await doc.open('Some words\n')
  await doc.at('words', { select: true })
  await doc.mode('Reading')
  await doc.type('("`')
  await doc.press('Backspace')
  await is(doc, 'Some words\n')
  await doc.open('Some ()\n', { readOnly: true })
  for (const mode of ['Live', 'Source']) {
    await doc.mode(mode)
    await doc.at(')')
    await doc.type('("`')
    await doc.press('Backspace')
    await is(doc, 'Some ()\n')
  }
})

test('a bracket of an input method has no pair', async ({ doc, page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium takes the words of an input method from a test')
  await doc.open('\n')
  await doc.at('')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: '(', selectionStart: 1, selectionEnd: 1 })
  await doc.drawn()
  await cdp.send('Input.insertText', { text: '(' })
  await is(doc, '(\n')
})
