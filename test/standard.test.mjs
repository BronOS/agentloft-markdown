// Where a list begins right below words. What is expected here is what GitHub makes of each text.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as sdk from '/sdk/1/editor.js'
import { stateOf } from '../testkit/node.mjs'
import { readLine } from '../view/live/lines.js'

const { ensureSyntaxTree, syntaxTree } = sdk.language

const OWNER = '1. one\n  - a\n  - b\n2. two\n  - x\n3. three\n  - c'

/** The lists of a text from the outside in, with the first number and how many items each has: `ol2:1(ul:2)`. */
function lists(state, tree = syntaxTree(state)) {
  const within = (node) => {
    const out = []
    for (let n = node.firstChild; n !== null; n = n.nextSibling) {
      const inner = within(n)
      if (n.name !== 'OrderedList' && n.name !== 'BulletList') {
        out.push(...inner)
        continue
      }
      const start = n.name === 'BulletList' ? 'ul' : `ol${parseInt(state.sliceDoc(n.from, n.to), 10)}`
      out.push(`${start}:${n.getChildren('ListItem').length}${inner.length > 0 ? `(${inner.join(' ')})` : ''}`)
    }
    return out
  }
  return within(tree.topNode).join(' ')
}

test('a number that is not in the item above begins a list, whatever it is', async () => {
  const cases = [
    [OWNER, 'ol1:1 ul:2 ol2:1 ul:1 ol3:1 ul:1'],
    ['- a\n2. b', 'ul:1 ol2:1'],
    ['- a\n2) b\n3) c', 'ul:1 ol2:2'],
    ['- a\n1984. b', 'ul:1 ol1984:1'],
    ['- a\n3.', 'ul:1 ol3:1'],
    ['- a\nlazy\n2. b', 'ul:1 ol2:1'],
    ['- # h\n2. b', 'ul:1 ol2:1'],
    ['> words\n2. b', 'ol2:1'],
    ['> - a\n> 2. b', 'ul:1 ol2:1'],
    ['> - a\n2. b', 'ul:1 ol2:1'],
    ['- a\n  > words\n  2. b', 'ul:1(ol2:1)'],
    ['1. a\n   - b\n2. c', 'ol1:2(ul:1)'],
    ['1. a\n  - ', 'ol1:1 ul:1'],
    // Words of the paragraph that it is in.
    ['words\n2. b', ''],
    ['words\n1. b', 'ol1:1'],
    ['> words\n> 2. b', ''],
    ['- a\n  2. b', 'ul:1'],
    ['- a\n  words\n  2. b', 'ul:1'],
    ['- a\n    2. b', 'ul:1'],
    ['- a\n2.b', 'ul:1'],
    ['- a\n1234567890. b', 'ul:1'],
    ['- a\n```\n2. b\n```', 'ul:1'],
  ]
  for (const [text, want] of cases) assert.equal(lists(await stateOf(text)), want, JSON.stringify(text))
})

test('such numbers are drawn as numbers, and bullets with too few spaces beside them', async () => {
  const state = await stateOf(OWNER)
  const lines = Array.from({ length: state.doc.lines }, (_, i) => readLine(state, state.doc.line(i + 1)))
  const kinds = lines.map((l) => l.marks.map((m) => m.kind).join(' '))
  assert.deepEqual(kinds, ['number', 'item', 'item', 'number', 'item', 'number', 'item'])
  assert.equal(new Set(lines.map((l) => l.indent)).size, 1)
  const box = await stateOf('- a\n2. [x] b')
  assert.equal(readLine(box, box.doc.line(2)).done, true)
})

test('after any change the parser finds what it finds in the whole text', async () => {
  let seed = 7
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n
  const PIECES = ['- ', '2. ', '1. ', '  ', '   ', '> ', '\n', '\n', '\n', 'word', 'word ', '3.', '-']
  for (let round = 0; round < 150; round++) {
    let state = await stateOf(Array.from({ length: 30 }, () => PIECES[next(PIECES.length)]).join(''))
    for (let k = 0; k < 6; k++) {
      const from = next(state.doc.length + 1)
      const to = Math.min(state.doc.length, from + next(3))
      state = state.update({ changes: { from, to, insert: PIECES[next(PIECES.length)] } }).state
      const text = state.doc.toString()
      const whole = await stateOf(text)
      assert.equal(lists(state, ensureSyntaxTree(state, text.length, 60_000)), lists(whole), JSON.stringify(text))
    }
  }
})
