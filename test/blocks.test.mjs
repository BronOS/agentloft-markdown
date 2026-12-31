import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stateOf } from '../testkit/node.mjs'
import { calloutOf, codeAt, codeOf } from '../view/live/blocks.js'
import { drawn } from '../view/live/draw.js'
import { headings, wordsOf } from '../view/live/headings.js'
import { readLine } from '../view/live/lines.js'

const read = async (text) => {
  const state = await stateOf(text)
  return Array.from({ length: state.doc.lines }, (_, i) => readLine(state, state.doc.line(i + 1)))
}
/** The classes of each line, with the caret at `|`. */
const classes = async (text) => {
  const at = text.indexOf('|')
  const state = await stateOf(text.replace('|', ''))
  const out = []
  const caret = at < 0 ? [] : [{ from: at, to: at }]
  drawn(state, [{ from: 0, to: state.doc.length }], caret).between(0, state.doc.length, (from, to, { spec }) => {
    if (from === to && spec.class) out.push(spec.class)
  })
  return out
}
const heads = async (text) => {
  const state = await stateOf(text)
  return headings(state).map((h) => [h.level, wordsOf(state, h)])
}

test('the lines of a block of code: its fences, its first and its last, and whether it is closed', async () => {
  const sketch = (all) => all.map(({ raw }) => raw === null ? '-' : [
    raw.first && 'first', raw.last && 'last', raw.fence && 'fence', raw.beside && 'beside', !raw.closed && 'open',
  ].filter(Boolean).join(' '))
  assert.deepEqual(sketch(await read('a\n\n```ts\nb\nc\n```\nd')), ['-', '-', 'first fence', 'beside', '', 'last fence', '-'])
  assert.deepEqual(sketch(await read('```\n```')), ['first fence', 'last fence'])
  assert.deepEqual(sketch(await read('```\na\n')), ['first fence open', 'beside open', 'last open'])
  assert.deepEqual(sketch(await read('```')), ['first last fence open'])
  assert.deepEqual(sketch(await read('> ~~~\n> a\n> ~~~\nb')), ['first fence', 'beside', 'last fence', '-'])
  assert.deepEqual(sketch(await read('    a\n\n    b\n\nc')), ['first beside', '', 'last', '-', '-'])
  assert.deepEqual(sketch(await read('<div>\na\n</div>')), ['first', '', 'last'])
})

test('the language of a block of code, and no other of its words', async () => {
  for (const [info, language] of [['ts', 'ts'], ['ts title="a"', 'ts'], [' js {1,2}', 'js'], ['js{1}', 'js'], ['', '']]) {
    assert.equal((await read(`\`\`\`${info}\na\n\`\`\``))[0].raw.language, language, info)
  }
  assert.equal((await read('<div>'))[0].raw.language, null)
})

test('Copy takes the code alone, wherever its block is', async () => {
  const copy = async (text) => {
    const state = await stateOf(text)
    return codeOf(state, codeAt(state, text.search(/`|~|\S {4}|^(?: {4}|\t)/m)), readLine)
  }
  assert.equal(await copy('a\n\n```ts\nb\n\n  c\n```\nd'), 'b\n\n  c')
  assert.equal(await copy('> ```\n> a\n>\n>   b\n> ```'), 'a\n\n  b')
  assert.equal(await copy('- ```\n  a\n\n    b\n  ```'), 'a\n\n  b')
  assert.equal(await copy('- > ~~~\n  > a\n  > ~~~'), 'a')
  assert.equal(await copy('```\nnot closed\n'), 'not closed\n')
  assert.equal(await copy('```\n```'), '')
  assert.equal(await copy('  ```\n  a\n    b\n c\n  ```'), 'a\n  b\nc')
  assert.equal(await copy('    a\n\n      b\n\nc'), 'a\n\n  b')
  // A tab of the code is the code's, wherever the fence stands.
  assert.equal(await copy('1. Step\n\n    ```go\n    a {\n    \tb\n    }\n    ```'), 'a {\n\tb\n}')
  assert.equal(await copy('  ```\n  a:\n  \tb\n  ```'), 'a:\n\tb')
  assert.equal(await copy('```\n\ta\n```'), '\ta')
  assert.equal(await copy('    a:\n    \tb'), 'a:\n\tb')
  assert.equal(await copy('\ta:\n\t\tb'), 'a:\n\tb')
  // A tab that begins before the fence's place and goes on after it leaves the rest.
  assert.equal(await copy('  ```\n\ta\n  ```'), '  a')
})

test('a callout is a quote that begins with its kind', async () => {
  const of = async (text) => {
    const state = await stateOf(text)
    let quote = null
    const { syntaxTree } = (await import('/sdk/1/editor.js')).language
    syntaxTree(state).iterate({ enter: (n) => { if (n.name === 'Blockquote') quote ??= n.node } })
    const c = calloutOf(state, quote)
    return c && [c.kind, c.name, state.sliceDoc(c.mark, c.title), state.doc.lineAt(c.title).text.slice(c.title)]
  }
  for (const kind of ['note', 'tip', 'important', 'warning', 'caution']) {
    assert.equal((await of(`> [!${kind.toUpperCase()}]\n> a`))[0], kind)
  }
  assert.deepEqual(await of('> [!WARNING] Not on a Friday\n> a'), ['warning', 'Warning', '[!WARNING] ', 'Not on a Friday'])
  assert.deepEqual(await of('>[!tip]- folded'), ['tip', 'Tip', '[!tip]- ', 'folded'])
  assert.deepEqual(await of('> [!TODO]'), ['note', 'Todo', '[!TODO]', ''])
  for (const text of ['> a [!NOTE]', '> [NOTE]', '> [!NOTE](a)', '> a\n> [!NOTE]', '> [!]']) assert.equal(await of(text), null, text)
})

test('the box of a callout is around its lines and around none of the others', async () => {
  const name = (c) => c && [c.kind, c.first && 'first', c.last && 'last', c.at].filter((w) => w !== false).join(' ')
  const boxes = (all) => all.map(({ callout, bars, indent }) => [name(callout), bars, indent])
  assert.deepEqual(boxes(await read('> [!NOTE]\n> a\nb\n\nc')), [['note first 0', [], 15], ['note 0', [], 15], ['note last 0', [], 15], 
    [null, [], 0], [null, [], 0]])
  // One in another: the outer one is the box, the inner one a quote in it.
  const nested = await read('> [!TIP]\n> > [!NOTE]\n> > a')
  assert.deepEqual(boxes(nested), [['tip first 0', [], 15], ['tip 0', [15], 34], ['tip last 0', [15], 34]])
  assert.deepEqual(boxes(await read('> a\n> > [!NOTE]')), [[null, [0], 19], ['note first last 19', [0], 34]])
  assert.deepEqual(boxes(await read('- > [!NOTE]\n  > - a')), [['note first 24', [], 39], ['note last 24', [], 63]])
})

test('the fences of a block show with the caret anywhere in it, and those of one that is not closed always', async () => {
  const here = async (text) => (await classes(text)).map((c) => c.split(' ').includes('md-here'))
  assert.deepEqual(await here('a\n\n```\nb|\nc\n```'), [false, false, true, true, true, true])
  assert.deepEqual(await here('a|\n\n```\nb\nc\n```'), [true, false, false, false, false, false])
  assert.deepEqual(await here('```\nb\n```\n|'), [false, false, false, true])
  assert.deepEqual(await here('a|\n\n```\nb'), [true, false, true, true])
  assert.deepEqual(await here('---\na: 1|\n---\nb'), [true, true, true, false])
})

test('the properties at the top are no headings of the outline, and no block of the text', async () => {
  assert.deepEqual(await heads('---\ntitle: a\n---\n# A\n\n---\n\nb\n---\n'), [[1, 'A'], [2, 'b']])
  assert.deepEqual(await heads('---\n# a comment\nb: 1\n---\n\n## B'), [[2, 'B']])
  const first = (await classes('---\na: 1\n# c\n---\n\n---')).map((c) => c.split(' ')[0])
  assert.deepEqual(first, ['md-prop', 'md-prop', 'md-prop', 'md-prop', 'md-blank', 'md-rule'])
})

test('the outline has the document’s headings, in words', async () => {
  const text = '# One *two* `three`\n\n## [Four](http://a.b) ##\n\nFive\n===\n\n> # quoted\n\n- # listed\n\n' +
    '```\n# code\n```\n\n#\n\n#### 5 \\* 6 <http://c.d>\n'
  assert.deepEqual(await heads(text), [[1, 'One two three'], [2, 'Four'], [1, 'Five'], [4, '5 * 6 http://c.d']])
})
