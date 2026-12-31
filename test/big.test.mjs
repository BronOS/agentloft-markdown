import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stateOf } from '../testkit/node.mjs'
import { cellsIn, MOST_CELLS, MOST_TEXT, tooBig } from '../view/big.js'
import { readTable } from '../view/tables/edits.js'

const table = (rows, wide, lead = '') => [' h |'.repeat(wide), '---|'.repeat(wide),
  ...Array.from({ length: rows - 1 }, () => ' x |'.repeat(wide))]
  .map((line) => `${lead}|${line}`).join('\n')

test('the cells of the largest table are counted by its lines', () => {
  assert.equal(cellsIn(''), 0)
  assert.equal(cellsIn('Words | and more\n\nNo table | here\n'), 0)
  assert.equal(cellsIn(table(3, 4)), 12)
  assert.equal(cellsIn(`# Head\n\n${table(3, 4)}\n\nWords\n\n${table(5, 2)}\n\nEnd`), 12)
  assert.equal(cellsIn(`${table(9, 2, '> ')}\n\n${table(3, 3)}`), 18)
  // Without the outer pipes, and with the line ends of Windows.
  assert.equal(cellsIn('a | b\n:-- | --:\nc | d\ne | f'), 6)
  assert.equal(cellsIn(table(4, 3).replaceAll('\n', '\r\n')), 12)
  assert.equal(cellsIn('---\ntitle: a | b\n---\n\nc | d\n'), 0)
})

test('only what Live is slow with is too big, and it is said in words', () => {
  assert.equal(tooBig(table(MOST_CELLS / 4, 4)), null)
  assert.deepEqual(tooBig(table(3000, 4)), {
    what: 'Shown as source: a table here has 12,000 cells', why: 'Live can be slow with a table this large.',
  })
  // Many tables are not slow.
  assert.equal(tooBig(`${table(4, 3)}\n\n`.repeat(3000)), null)
  assert.equal(tooBig('x'.repeat(MOST_TEXT)), null)
  assert.equal(tooBig('words\n'.repeat(1_000_000))?.what, 'Shown as source: this file is 6 MB')
  // As the disk has it, and not by its letters.
  assert.equal(tooBig('ж'.repeat(MOST_TEXT + 1))?.what, 'Shown as source: this file is 10 MB')
})

test('it is known at once, whatever the text is', () => {
  const texts = ['|'.repeat(5e6), '|\n'.repeat(2.5e6), 'x\n'.repeat(2.5e6), '| -\n'.repeat(1.2e6), '- '.repeat(2.5e6),
    '|---'.repeat(1.2e6), `${'>'.repeat(5e6)}|`]
  for (const text of texts) {
    const start = performance.now()
    tooBig(text)
    assert.ok(performance.now() - start < 1000, text.slice(0, 8))
  }
})

test('a line of any signs is read once', () => {
  const room = ' '.repeat(9900)
  for (const line of [`${room}|x`, `|-${room}x`, `|${'- '.repeat(4900)}x`, `|${room}-${room}`, '|:'.repeat(4900)]) {
    const text = `${line}\n`.repeat(Math.ceil(2e6 / line.length))
    const start = performance.now()
    cellsIn(text)
    assert.ok(performance.now() - start < 1000, line.slice(0, 8))
  }
})

/** Numbers that look random and are the same each time. */
function chance(seed) {
  let x = seed
  return (all) => {
    x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0
    return all[(x >>> 8) % all.length]
  }
}

test('the rows are those that the parser counts, with a pipe or without one', async () => {
  assert.equal(cellsIn(`a | b\n--|--\n${'one cell\n'.repeat(3000)}`), 6002)
  assert.ok(tooBig(`a | b\n--|--\n${'one cell\n'.repeat(3000)}`))
  const { syntaxTree } = (await import('/sdk/1/editor.js')).language
  const LINES = ['words', '| c | d |', 'c | d', '|', 'c \\| d', '- item', '-', '# head', '#no', '```', '---', '===', '***', '* * *', '1. one', '2. two', '<div>', '<b>x</b>', '<!-- x',
    '', '    deep', '  | c |', '> said', '---|---', '`x`', '~~~', '=x', '+ x', '1) x', '-x', '**x**']
  for (let seed = 1; seed <= 6000; seed++) {
    const one = chance(seed * 7919)
    const lead = one(['', '', '> '])
    const header = one(['a | b', '| a | b |', '| a \\| c | b', 'a'])
    const lines = [header, one(['--|--', '|---|---|', '| :- | -: |', '|-|-|-|', '|--|'])]
    for (let n = one([0, 1, 2, 3, 4]); n > 0; n--) lines.push(one(LINES))
    const text = `${one(['', '', `${lead}Words\n`, `${lead}# Head\n`])}${lines.map((l) => (lead + l).trimEnd()).join('\n')}`
    // What looks like a table in code or HTML is counted as one.
    if (/^(?:> )?(?:```|~~~|<div>|<!--)[^]*---\|---/m.test(text)) continue
    const state = await stateOf(text)
    let want = 0
    syntaxTree(state).iterate({ enter(n) {
      if (n.name !== 'Table') return
      const { width, rows } = readTable(state, n.node)
      want = Math.max(want, width * rows.length)
    } })
    assert.equal(cellsIn(text), want, `${seed}\n${text}`)
  }
})
