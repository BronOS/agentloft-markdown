import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stateOf } from '../testkit/node.mjs'
import { attempt, drawn } from '../view/live/draw.js'
import { propertiesEnd, readLine, tickAt } from '../view/live/lines.js'
import { drawMarks } from '../view/live/marks.js'

/** What is drawn of a text whose caret is at `|`, or whose selection is from one `|` to the other; none without one. */
async function draw(text) {
  const [a, b, c] = text.split('|')
  const state = await stateOf([a, b, c].filter((x) => x !== undefined).join(''))
  const shown = b === undefined ? [] : [{ from: a.length, to: a.length + (c === undefined ? 0 : b.length) }]
  const out = []
  drawn(state, [{ from: 0, to: state.doc.length }], shown).between(0, state.doc.length, (from, to, { spec }) => {
    out.push({ words: state.sliceDoc(from, to), name: spec.class ?? 'box', from })
  })
  out.sort((x, y) => x.from - y.from)
  return { state, of: (name) => out.filter((d) => d.name.split(' ').includes(name)).map((d) => d.words), out }
}

test('the marks of a piece show when the caret or the selection touches it, and no others', async () => {
  const cases = [
    ['a **b** `c`', [], ['**', '**', '`', '`']],
    ['a| **b** `c`', [], ['**', '**', '`', '`']],
    ['a |**b** `c`', ['**', '**'], ['`', '`']],
    ['a **|b** `c`', ['**', '**'], ['`', '`']],
    ['a **b**| `c`', ['**', '**'], ['`', '`']],
    ['a **b** |`c`', ['`', '`'], ['**', '**']],
    ['|a **b|** `c`', ['**', '**'], ['`', '`']],
    ['|a **b** `c`|', ['**', '**', '`', '`'], []],
    // One inside another.
    ['**b [w|](u)** *i*', ['**', '[', '](u)', '**'], ['*', '*']],
    ['**b| [w](u)**', ['**', '**'], ['[', '](u)']],
    ['***x|***', ['*', '**', '**', '*'], []],
  ]
  for (const [text, on, off] of cases) {
    const d = await draw(text)
    assert.deepEqual([d.of('md-mark'), d.of('md-off')], [on, off], text)
  }
})

test('what is drawn inside a line, and what stays as it is written', async () => {
  const cases = [
    ['~~a~~ ~b~', 'md-struck', ['a']],
    ['[a b](c "d")', 'md-link', ['a b']],
    ['<https://a.example> https://b.example', 'md-link', ['https://a.example', 'https://b.example']],
    ['`` a` ``', 'md-code', ['`` a` ``']],
    ['`` a` ``', 'md-off', ['`` ', ' ``']],
    ['\\*a\\*', 'md-off', ['\\', '\\']],
    // No links: nothing says where to.
    ['a[0] [b] [c][d] [](e)', 'md-link', []],
    ['a[0] [b] [c][d] [](e)', 'md-off', []],
    // Its mark goes over the end of the line.
    ['[a](b\n"c") **d**', 'md-off', ['**', '**']],
    ['> **a\n> b**', 'md-bold', ['a', 'b']],
    ['```\n**a**\n```', 'md-bold', []],
    ['---\na: **b**\n---\n**c**', 'md-bold', ['c']],
  ]
  for (const [text, name, words] of cases) assert.deepEqual((await draw(text)).of(name), words, `${text} ${name}`)
})

test('the marks at the start of a line show when the line has the caret', async () => {
  for (const [text, mark] of [
    ['# A', '# '], ['###### A', '###### '], ['- a', '- '], ['> a', '> '], ['- [ ] a', '- [ ] '],
    ['* [x] a', '* [x] '], ['> ## a', '> ## '], ['- # a', '- # '],
  ]) {
    assert.deepEqual((await draw(`${text}\n\nb`)).of('md-seen'), [], text)
    for (const at of [0, 1, text.length]) {
      assert.deepEqual((await draw(`${text.slice(0, at)}|${text.slice(at)}\n\nb`)).of('md-seen'), [mark], `${text} at ${at}`)
    }
    assert.deepEqual((await draw(`${text}\n|\nb`)).of('md-seen'), [], `${text}, the caret below`)
  }
  // A number is its own mark, a box is not.
  assert.deepEqual((await draw('1. a\n2) b')).of('md-seen'), ['1. ', '2) '])
  assert.deepEqual((await draw('- [ ] a')).of('box'), ['- [ ] '])
  assert.deepEqual((await draw('- [ ] a|')).of('box'), [])
  assert.deepEqual((await draw('- [ ] a|')).of('md-tick'), ['- [ ] '])
  // The marks around a heading belong together.
  assert.deepEqual((await draw('## A ##')).of('md-off'), [' ##'])
  assert.deepEqual((await draw('## A| ##')).of('md-tail'), [' ##'])
  assert.deepEqual((await draw('A|\n===')).of('md-here').length, 2)
})

test('what a line is, and how far its words are from the edge', async () => {
  const at = async (text, n = 1) => {
    const state = await stateOf(text)
    const r = readLine(state, state.doc.line(n))
    return [r.kind, r.indent, state.sliceDoc(r.words, state.doc.line(n).to)]
  }
  assert.deepEqual(await at('## A'), ['heading', 0, 'A'])
  assert.deepEqual(await at('- a\n  - b\n    1. c', 2), ['text', 48, 'b'])
  assert.deepEqual(await at('- a\n  - b\n    1. c', 3), ['text', 72, 'c'])
  // Indented by more than the list needs, as many files are.
  assert.deepEqual(await at('- a\n    - b\n        1. c', 2), ['text', 48, 'b'])
  assert.deepEqual(await at('- a\n    - b\n        1. c', 3), ['text', 72, 'c'])
  assert.deepEqual(await at('1. a\n    - [ ] b\n      goes on', 3), ['text', 48, 'goes on'])
  assert.deepEqual(await at('  1. a\n  2. b', 2), ['text', 24, 'b'])
  assert.deepEqual(await at('- a\n  goes on', 2), ['text', 24, 'goes on'])
  assert.deepEqual(await at('- a\ngoes on', 2), ['text', 24, 'goes on'])
  assert.deepEqual(await at('- a\n\n  later', 3), ['text', 24, 'later'])
  assert.deepEqual(await at('> a\nb', 2), ['text', 19, 'b'])
  assert.deepEqual(await at('> > a'), ['text', 38, 'a'])
  assert.deepEqual(await at('> - a'), ['text', 43, 'a'])
  assert.deepEqual(await at('- > a'), ['text', 43, 'a'])
  assert.deepEqual(await at('\t- a\n', 1), ['raw', 0, '\t- a'])
  assert.deepEqual(await at('- a\n\t- b', 2), ['text', 48, 'b'])
  assert.deepEqual(await at('***'), ['rule', 0, '***'])
  assert.deepEqual(await at('- '), ['text', 24, ''])
  // Of code in a list only the list's part of the room is taken away.
  assert.deepEqual(await at('- ```\n    a\n  ```', 2), ['raw', 24, '  a'])
  assert.deepEqual(await at('-     a'), ['raw', 24, '    a'])
  // Not yet: what comes next may make it something else.
  for (const text of ['-', '#', '1.']) assert.deepEqual(await at(text), ['text', 0, text])
  assert.equal((await at('words\n-'))[0], 'text')
  assert.equal((await at('words\n---'))[0], 'heading')
})

test('a line is written from the right when its words begin so', async () => {
  for (const [text, rtl] of [['שלום abc', true], ['- 1 שלום', true], ['## مرحبا', true],
    ['abc שלום', false], ['123', false], ['', false]]) {
    const state = await stateOf(text)
    assert.equal(readLine(state, state.doc.line(1)).rtl, rtl, text)
  }
})

test('the properties at the top are no rule and no heading', async () => {
  assert.equal(propertiesEnd(await stateOf('---\na: 1\n---\n# A')), 12)
  for (const text of ['---', '---\n\na\n\n---\n', '---\na: 1\n', '\n---\na: 1\n---', '# A']) {
    assert.equal(propertiesEnd(await stateOf(text)), 0, text)
  }
  // Nothing is drawn in their lines, whatever those have: rows stand in their place.
  assert.deepEqual((await draw('---\na: "**b**"\n---\n# A')).out.filter((d) => d.from < 16), [])
  assert.deepEqual((await draw('---\na: 1\n---\n# A')).of('md-heading').length, 1)
})

test('a tick changes one character', async () => {
  const ticked = async (text, pos) => {
    const state = await stateOf(text)
    const changes = tickAt(state, pos)
    return changes && state.update({ changes }).state.doc.toString()
  }
  assert.equal(await ticked('- [ ] a\n  - [X]  b', 3), '- [x] a\n  - [X]  b')
  assert.equal(await ticked('- [ ] a\n  - [X]  b', 12), '- [ ] a\n  - [ ]  b')
  assert.equal(await ticked('> 1. [ ] a', 0), '> 1. [x] a')
  for (const text of ['- a [ ] b', '[ ] a', '- [] a', '- [ ]a', '```\n- [ ] a\n```']) {
    assert.equal(await ticked(text, text.length - 1), null, text)
  }
})

test('a piece that cannot be drawn shows as it is written, and the rest goes on', async (t) => {
  const said = t.mock.method(console, 'error', () => {})
  const state = await stateOf('**a** *b* **c**')
  const broken = () => {
    throw new Error('no')
  }
  const works = ({ from, to }) => ({ name: 'md-italic', from: from + 1, to: to - 1, marks: [[from, from + 1], [to - 1, to]] })
  const out = drawMarks(state, 0, state.doc.length, () => false, attempt, { StrongEmphasis: broken, Emphasis: works })
  assert.deepEqual(out.map((d) => [d.from, d.to]), [[6, 7], [8, 9], [7, 8]])
  assert.equal(said.mock.callCount(), 1)
})
