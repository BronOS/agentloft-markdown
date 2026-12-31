import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cellsIn, MOST_CELLS, MOST_TEXT, tooBig } from '../view/big.js'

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
