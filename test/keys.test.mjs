// What the keys, the bar and the menu of `/` do to a text. `«` and `»` are the ends of what is selected, `^` is the caret.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as sdk from '/sdk/1/editor.js'
import { stateOf } from '../testkit/node.mjs'
import { lastFormat, looksOf, press } from '../view/format.js'
import { adding, named, THINGS } from '../view/insert.js'
import { endItem, moveItems } from '../view/lists.js'
import { parsedTo } from '../view/tables/edits.js'

const { EditorSelection, EditorState } = sdk.state
const { syntaxTree } = sdk.language

async function stateAt(marked) {
  const [a, b] = [marked.search(/[«^]/), marked.replace(/[«^]/, '').indexOf('»')]
  const state = await stateOf(marked.replace(/[«»^]/g, ''), [lastFormat, EditorState.allowMultipleSelections.of(true)])
  return state.update({ selection: { anchor: a, head: b < 0 ? a : b } }).state
}
const shown = ({ doc, selection: { main } }) => {
  const text = doc.toString()
  return main.empty ? `${text.slice(0, main.head)}^${text.slice(main.head)}`
    : `${text.slice(0, main.from)}«${text.slice(main.from, main.to)}»${text.slice(main.to)}`
}
/** As much of an editor as `press` takes. */
const viewOf = (state) => ({
  state,
  dispatch(spec) {
    const next = this.state.update(spec).state
    this.state = parsedTo(next, next.doc.length) ?? next
  },
})
const pressed = async (marked, ...kinds) => {
  const view = viewOf(await stateAt(marked))
  for (const kind of kinds) press(view, ...[kind].flat().toSpliced(1, 0, null))
  return shown(view.state)
}
const same = async (kind, pairs) => {
  for (const [from, to] of pairs) assert.equal(await pressed(from, kind), to, `${JSON.stringify(from)}, ${kind}`)
}

test('what is selected gets its marks, and the words stay selected', async () => {
  await same('bold', [
    ['a «word» b', 'a **«word»** b'],
    ['a« word »b', 'a« **word** »b'],
    ['# «Head»', '# **«Head»**'],
    ['«- one\n- two»', '«- **one**\n- **two»**'],
    ['«> said\n\n1. n»', '«> **said**\n\n1. **n»**'],
    ['- [ ] «do»', '- [ ] **«do»**'],
  ])
  await same('code', [['a «b`c» d', 'a ``«b`c»`` d'], ['«`x`y»', '`«xy»`']])
  await same('struck', [['«a»', '~~«a»~~']])
})

test('all of it has the look already: it goes', async () => {
  await same('bold', [
    ['a **«word»** b', 'a «word» b'],
    ['a «**word**» b', 'a «word» b'],
    ['__«word»__', '«word»'],
    ['**one «two» three**', '**one** «two» **three**'],
    ['***«a»***', '*«a»*'],
  ])
  await same('italic', [['***«a»***', '**«a»**'], ['_«a»_', '«a»']])
  await same('code', [['`«a»`', '«a»'], ['`` «a`b» ``', '«a`b»']])
})

test('what is formatted in part becomes one piece', async () => {
  await same('bold', [
    ['«**a** b»', '**«a b»**'],
    ['**a** «b»', '**a «b»**'],
    ['a «b **c» d** e', 'a **«b c» d** e'],
    ['«a [b](c)» d', '**«a [b](c)»** d'],
    ['a [b «c](d) e»', 'a **[b «c](d) e»**'],
    // Marks right between a letter and a bracket would be only signs.
    ['a f«(b)»c d', 'a **f«(b)»c** d'],
  ])
})

test('nothing is formatted where marks are only signs', async () => {
  for (const text of ['```\n«code»\n```', '    «code»', '---\n«a: 1»\n---\n', '«---»', '[a]: «https://x.example»']) {
    for (const kind of ['bold', 'italic', 'code', 'link']) assert.equal(await pressed(text, kind), text, `${text} ${kind}`)
  }
})

test('of a table the cells get marks, and never its lines', async () => {
  await same('bold', [
    ['| a | b |\n|---|---|\n| «c» | d |', '| a | b |\n|---|---|\n| **«c»** | d |'],
    ['«| a | b |\n|---|---|\n| c | d |»', '«| **a** | **b** |\n|---|---|\n| **c** | **d** |»'],
  ])
})

test('with nothing selected: a word, marks to type in, and out over their edge', async () => {
  await same('bold', [
    ['a wo^rd b', 'a **wo^rd** b'],
    ['a ^', 'a **^**'],
    ['a **^**', 'a ^'],
    ['**wo^rd**', 'wo^rd'],
    ['**word^**', '**word**^'],
    ['**word**^', '**word^**'],
  ])
  assert.equal(await pressed('^', 'italic', 'italic'), '^')
  assert.equal(await pressed('wo^rd', 'bold', 'bold'), 'wo^rd')
})

test('a link, with its address to be written', async () => {
  await same('link', [
    ['a «word» b', 'a [word](«address») b'],
    ['a wo^rd b', 'a [word](«address») b'],
    ['a [wo^rd](x.md)', 'a [word](«x.md»)'],
    ['[word](«address»)', '«word»'],
    ['«https://x.example»', '[«words»](https://x.example)'],
    ['«a\nb»', '«a\nb»'],
    ['«**a** b»', '[**a** b](«address»)'],
  ])
  assert.equal(await pressed('a «word» b', 'link', 'link'), 'a «word» b')
})

test('an `_` that is typed is one, but in a word it marks nothing', async () => {
  assert.equal(await pressed('a «b» c', ['italic', '_']), 'a _«b»_ c')
  assert.equal(await pressed('a«b»c', ['italic', '_']), 'a*«b»*c')
})

// ── Any text ──

/** Always the same chances. */
function chance(seed) {
  let n = seed
  const next = (most) => {
    n = (n * 48_271) % 2_147_483_647
    return n % most
  }
  return { next, one: (all) => all[next(all.length)] }
}
const PIECES = ['one', 'two', ' ', ' ', ' ', ' ', '**bold**', '*it*', '_un_', '~~gone~~', '`code`', '**a *b* c**', '***both***',
  '[link](x.md)', '[**b** l](y)', '![pic](p.png)', 'https://x.example', '\\*', '&amp;', '.', ',', '(', ')', '`` a`b ``', '*', '**',
  '\n', '\n\n', '\n- ', '\n> ', '\n1. ', '\n# ', '\n- [ ] ', '\n| a | **b** |\n|---|---|\n| `c` | d e |\n\n', '\n```\nx\n```\n']
const anyText = (luck) => Array.from({ length: 1 + luck.next(9) }, () => luck.one(PIECES)).join('')

/** What one reads: all but the marks. */
const readable = (state) => {
  const text = state.doc.toString()
  let out = ''
  let at = 0
  syntaxTree(state).iterate({
    enter({ name, from, to }) {
      if (!/^(?:EmphasisMark|StrikethroughMark|CodeMark)$/.test(name)) return
      out += text.slice(at, from)
      at = to
    },
  })
  // A space beside a backtick is a part of the marks.
  return (out + text.slice(at)).replace(/\s+/g, '')
}

test('any text, anything selected: the same press again gives back every byte, and what is selected', async () => {
  for (let seed = 1; seed <= 3000; seed++) {
    const luck = chance(seed * 7919)
    const text = anyText(luck)
    const state = (await stateOf(text, [lastFormat])).update({
      selection: EditorSelection.single(luck.next(text.length + 1), luck.next(text.length + 1)),
    }).state
    for (const kind of ['bold', 'italic', 'struck', 'code', 'link']) {
      const view = viewOf(state)
      press(view, kind, null)
      if (view.state.doc.eq(state.doc)) continue
      press(view, kind, null)
      assert.equal(shown(view.state), shown(state), `${seed} ${kind}`)
    }
  }
})

test('any text without loose marks: the words stay, and the look comes or goes', async () => {
  let count = 0
  const pieces = PIECES.filter((p) => !/^(?:\*+|\\\*|&amp;|\(|\))$/.test(p))
  for (let seed = 1; seed <= 3000; seed++) {
    const luck = chance(seed * 104_729)
    // With spaces between them no two pieces make a third one.
    const text = Array.from({ length: 1 + luck.next(7) }, () => luck.one(pieces)).join(' ')
    const state = (await stateOf(text, [lastFormat])).update({
      selection: EditorSelection.single(luck.next(text.length + 1), luck.next(text.length + 1)),
    }).state
    const was = state.selection.main.empty ? null : looksOf(state)
    if (was === null) continue
    for (const kind of ['bold', 'italic', 'struck']) {
      const view = viewOf(state)
      press(view, kind, null)
      const said = `${seed} ${kind}\n${shown(state)}\n=>\n${shown(view.state)}`
      assert.equal(readable(view.state), readable(state), said)
      const now = looksOf(view.state)
      assert.ok(now, said)
      assert.equal(now.on.has(kind), !was.on.has(kind), said)
      count++
    }
  }
  assert.ok(count > 3000)
})

// ── Lists ──

const list = async (change, pairs) => {
  for (const [from, to] of pairs) {
    const state = await stateAt(from)
    const done = change(state)
    assert.equal(done && shown(state.update(done).state), to, JSON.stringify(from))
  }
}

test('an empty item ends its list, or goes a level out', async () => {
  await list(endItem, [
    ['- one\n- ^', '- one\n\n^'],
    ['- one\n- two\n- ^', '- one\n- two\n\n^'],
    ['1. one\n2. ^', '1. one\n\n^'],
    ['- ^', '^'],
    ['> - one\n> - ^', '> - one\n>\n> ^'],
    ['- one\n  - ^', '- one\n- ^'],
    ['- [ ] one\n- [ ] ^', '- [ ] one\n\n^'],
    ['- one^', null],
    ['words^', null],
    ['- a\n- ^\n- b', '- a\n\n^\n- b'],
  ])
})

test('Tab takes an item in, with all that is in it', async () => {
  const into = (s) => moveItems(s, false)
  await list(into, [
    ['- one\n- t^wo', '- one\n  - t^wo'],
    ['- one\n- t^wo\n  - three\n- four', '- one\n  - t^wo\n    - three\n- four'],
    ['1. one\n2. t^wo\n3. three', '1. one\n   1. t^wo\n2. three'],
    ['- one\n  1. in\n- t^wo', '- one\n  1. in\n  2. t^wo'],
    ['- [ ] one\n- [x] t^wo', '- [ ] one\n  - [x] t^wo'],
    ['> - one\n> - t^wo', '> - one\n>   - t^wo'],
    ['- o^ne\n- two', '- o^ne\n- two'],
    ['- one\n«- two\n- three»', '- one\n  «- two\n  - three»'],
    ['words^', null],
    ['1. a\n1. b^\n1. c', '1. a\n   1. b^\n1. c'],
  ])
})

test('and Shift+Tab out again', async () => {
  await list((s) => moveItems(s, true), [
    ['- one\n  - t^wo', '- one\n- t^wo'],
    ['1. one\n   1. t^wo\n2. three', '1. one\n2. t^wo\n3. three'],
    ['- one\n  - t^wo\n    - three', '- one\n- t^wo\n  - three'],
    ['- o^ne', '- o^ne'],
  ])
})

// ── The menu ──

test('the menu finds by any part of a name, those that begin with it first', () => {
  assert.equal(named('').length, THINGS.length)
  assert.deepEqual(named('LI').map((t) => t.name), ['List', 'Checklist', 'Numbered list'])
  assert.deepEqual(named('usr'), [])
})

test('what is picked stands by itself, in a quote too', async () => {
  const add = async (marked, name) => {
    const state = await stateAt(marked)
    const { head } = state.selection.main
    const { change, caret } = adding(state, state.doc.toString().indexOf('/'), head, THINGS.find((t) => t.name === name))
    return shown(state.update({ changes: change, selection: { anchor: caret } }).state)
  }
  assert.equal(await add('/ta^', 'Table'), '| ^ |  |\n|---|---|\n|  |  |')
  assert.equal(await add('Words\n/^\nMore', 'Table'), 'Words\n\n| ^ |  |\n|---|---|\n|  |  |\n\nMore')
  assert.equal(await add('Words\n/^', 'Rule'), 'Words\n\n---\n^')
  assert.equal(await add('/^', 'Rule'), '***\n^')
  assert.equal(await add('Words\n/^', 'Heading 2'), 'Words\n## ^')
  assert.equal(await add('> Words\n> /^', 'List'), '> Words\n>\n> - ^')
  assert.equal(await add('- a\n/^\n- b', 'List'), '- a\n- ^\n- b')
  assert.equal(await add('> /^', 'Code block'), '> ```ts\n> ^\n> ```')
  assert.equal(await add('/^\nMore', 'Callout'), '> [!NOTE] Note\n> ^\n\nMore')
})
