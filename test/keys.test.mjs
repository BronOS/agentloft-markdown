// What the keys, the bar and the menu of `/` do to a text. `«` and `»` are the ends of what is selected, `^` is the caret.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as sdk from '/sdk/1/editor.js'
import { stateOf } from '../testkit/node.mjs'
import { lastFormat, looksOf, press, wrap } from '../view/format.js'
import { adding, named, THINGS } from '../view/insert.js'
import { dropMark, endItem, endQuote, moveItems, plainHeading, putBelow } from '../view/lists.js'
import { parsedTo } from '../view/tables/edits.js'
import { isRule } from '../view/tables/made.js'

const { countColumn, EditorSelection, EditorState } = sdk.state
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
  for (const kind of kinds) press(view, kind, null)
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
    // More than was selected gets it, and is selected then: the same press takes it off.
    ['a [b «c](d) e»', 'a **«[b c](d) e»**'],
    // Marks right between a letter and a bracket would be only signs.
    ['a f«(b)»c d', 'a **«f(b)c»** d'],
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
    ['[https://ex^ample.org](guide.md)', '[https://example.org](«guide.md»)'],
    ['[«https://example.org»](address)', '«https://example.org»'],
    ['[https://ex^ample.org][id]\n\n[id]: guide.md', '[https://ex^ample.org][id]\n\n[id]: guide.md'],
    ['«https://x.example»', '[«words»](https://x.example)'],
    ['«a\nb»', '«a\nb»'],
    ['«**a** b»', '[**a** b](«address»)'],
  ])
  assert.equal(await pressed('a «word» b', 'link', 'link'), 'a «word» b')
})

test('in code and in the properties no key for a look changes anything', async () => {
  for (const marked of ['```\n**^**\n```', '    **^**', '> ```\n> **^**\n> ```', '```\n*^*\n```', '```\n~~^~~', '```\n`^`\n```', '<div>\n**^**\n</div>',
    '---\na: **^**\n---\n', '```\na wo^rd\n```']) {
    for (const kind of ['bold', 'italic', 'struck', 'code', 'link']) assert.equal(await pressed(marked, kind), marked, `${marked} ${kind}`)
  }
  // Where they are marks they go as they came.
  await same('bold', [['a **^** b', 'a ^ b'], ['**^**', '^']])
})

test('a mark that is typed goes around, and takes nothing away', async () => {
  const typed = async (marked, signs) => {
    const view = viewOf(await stateAt(marked))
    for (const sign of signs) assert.ok(wrap(view, sign, null))
    return shown(view.state)
  }
  assert.equal(await typed('a «word» b', '*'), 'a *«word»* b')
  assert.equal(await typed('a «word» b', '**'), 'a **«word»** b')
  assert.equal(await typed('a «word» b', '__'), 'a __«word»__ b')
  assert.equal(await typed('a «word» b', '``'), 'a ``«word»`` b')
  assert.equal(await typed('a *«it»* b', '*'), 'a **«it»** b')
  assert.equal(await typed('*a* «b»', '*'), '*a* *«b»*')
  assert.equal(await typed('«- a\n- b»', '*'), '«- *a*\n- *b»*')
  // In a word a `_` marks nothing, and beside a loose `*` another one would not go around all.
  assert.equal(await typed('a«b»c', '_'), 'a*«b»*c')
  assert.equal(await typed('call «count(*)» now', '*'), 'call _«count(*)»_ now')
  assert.equal(await typed('«a`b» c', '`'), '``«a`b»`` c')
  assert.equal(wrap(viewOf(await stateAt('```\n«code»\n```')), '*', null), false)
  assert.equal(wrap(viewOf(await stateAt('a «b»')), 'x', null), false)
})

test('marks that would be only signs, or begin a block, do not come', async () => {
  await same('struck', [
    ['«~5 min» left\n\nMore', '«~5 min» left\n\nMore'],
    ['- «~5» left', '- «~5» left'],
    ['«~5 min\n\nMore»', '«~5 min\n\n~~More»~~'],
  ])
  await same('italic', [
    ['call «count(*)» now', 'call _«count(*)»_ now'],
    ['«2*3»', '_«2*3»_'],
    ['«f(*args)» a', '_«f(*args)»_ a'],
  ])
  // Some of it can have the look, and has it: the next press takes it off, though the rest never got it.
  const view = viewOf(await stateAt('«~5 min\n\nMore»'))
  press(view, 'struck', null)
  view.state = view.state.update({ selection: { anchor: 0 } }).state.update({ selection: { anchor: 0, head: view.state.doc.length } }).state
  press(view, 'struck', null)
  assert.equal(view.state.doc.toString(), '~5 min\n\nMore')
})

test('an item or a heading that has no words yet begins with a look', async () => {
  for (const [kind, out] of [['bold', '**^**'], ['italic', '*^*'], ['link', '[words](«address»)']]) {
    for (const begun of ['- ', '* ', '> - ', '# ', '1. ', '- [ ] ', '- a\n- ', '- a\n  - ']) {
      assert.equal(await pressed(`${begun}^`, kind), begun + out)
    }
  }
  assert.equal(await pressed('- ^', 'bold', 'bold'), '- ^')
  for (const none of ['---^', '* * * ^', '-^', '#^']) assert.equal(await pressed(none, 'bold'), none)
})

test('a long table is read once, and not for each of its rows', async () => {
  const state = await stateOf(`| a | b |\n|---|---|\n${'| some words | more |\n'.repeat(3000)}`)
  const all = state.update({ selection: { anchor: 0, head: state.doc.length } }).state
  const start = performance.now()
  assert.ok(looksOf(all))
  const view = viewOf(state.update({ effects: sdk.state.StateEffect.appendConfig.of(lastFormat), selection: all.selection }).state)
  press(view, 'code', null)
  assert.ok(view.state.doc.toString().endsWith('| `some words` | `more` |\n'))
  // Once for each row it takes seconds on any computer.
  assert.ok(performance.now() - start < 3000)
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

/** Each letter that one reads, and what it is in. */
const LOOKS = { bold: 'StrongEmphasis', italic: 'Emphasis', struck: 'Strikethrough' }
const letters = (state) => {
  const text = state.doc.toString()
  const all = Array.from(text, (sign, at) => ({ sign, at, in: new Set() }))
  const marks = new Set()
  syntaxTree(state).iterate({
    enter({ name, from, to }) {
      if (/^(?:EmphasisMark|StrikethroughMark)$/.test(name)) for (let i = from; i < to; i++) marks.add(i)
      if (/^(?:Paragraph|Document|Escape|EmphasisMark|StrikethroughMark|TableCell)$/.test(name)) return
      for (let i = from; i < to; i++) all[i]?.in.add(name)
    },
  })
  return all.filter((l) => !marks.has(l.at) && /\S/.test(l.sign))
}
const seen = (all) => all.map((l) => `${l.sign} ${[...l.in].toSorted()}`).join('\n')

test('any text, loose marks too: the letters stay, those that are selected get the look and no others, and lose it again', async () => {
  let [count, none, back] = [0, 0, 0]
  for (let seed = 1; seed <= 6000; seed++) {
    const luck = chance(seed * 104_729)
    const pieces = [...PIECES, '~', '~5', 'f(*a)', '2*3', '_']
    const text = Array.from({ length: 1 + luck.next(8) }, () => luck.one(pieces)).join(luck.one(['', ' ']))
    const state = (await stateOf(text, [lastFormat])).update({
      selection: EditorSelection.single(luck.next(text.length + 1), luck.next(text.length + 1)),
    }).state
    const { from, to, empty } = state.selection.main
    if (empty) continue
    for (const [kind, node] of Object.entries(LOOKS)) {
      const view = viewOf(state)
      const was = letters(state)
      if (!press(view, kind, null)) continue
      const said = `${seed} ${kind}\n${shown(state)}\n=>\n${shown(view.state)}`
      if (view.state.doc.eq(state.doc)) {
        none++
        continue
      }
      count++
      const now = letters(view.state)
      assert.equal(now.map((l) => l.sign).join(''), was.map((l) => l.sign).join(''), said)
      // Nothing but this look is another one.
      const rest = (all) => seen(all.map((l) => ({ ...l, in: new Set([...l.in].filter((n) => n !== node)) })))
      assert.equal(rest(now), rest(was), said)
      const mine = was.map((l, i) => ({ had: l.in.has(node), has: now[i].in.has(node), on: l.at >= from && l.at < to }))
      const gets = mine.some((l) => !l.had && l.has)
      assert.ok(!gets || !mine.some((l) => l.had && !l.has), said)
      if (!gets || mine.some((l) => l.had || (l.on && !l.has))) continue
      back++
      // All of it was without the look, so without it the text is the one it was.
      view.state = view.state.update({ selection: { anchor: 0 } }).state.update({ selection: view.state.selection }).state
      press(view, kind, null)
      assert.equal(view.state.doc.toString(), text, said)
    }
  }
  assert.ok(count > 4000 && back > 3000, `${count} ${back}`)
  assert.ok(none < count / 20, `${none} of ${count} could not be done`)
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

test('a tab after a mark is as wide as it is there', async () => {
  await list(INTO, [
    ['-\tparent\n- child^', '-\tparent\n    - child^'],
    ['1.\tparent\n2. child^', '1.\tparent\n    1. child^'],
    // The words stay where the tab holds them, and so does what is below them.
    ['- a\n-\tb^\n    more', '- a\n  -\tb^\n    more'],
  ])
  await list(OUT, [['-\ta\n    -\tb^\n        more', '-\ta\n-\tb^\n    more'], ['- a\n  -\tb^\n    more', '- a\n-\tb^\n    more']])
})

test('and Shift+Tab out again', async () => {
  await list((s) => moveItems(s, true), [
    ['- one\n  - t^wo', '- one\n- t^wo'],
    ['1. one\n   1. t^wo\n2. three', '1. one\n2. t^wo\n3. three'],
    ['- one\n  - t^wo\n    - three', '- one\n- t^wo\n  - three'],
    ['- o^ne', '- o^ne'],
  ])
})

const [INTO, OUT] = [(s) => moveItems(s, false), (s) => moveItems(s, true)]

test('a list that is indented by more than its marks need', async () => {
  await list(INTO, [
    ['- a\n    - b\n- c^', '- a\n    - b\n    - c^'],
    ['- a\n    - b\n    - c^', '- a\n    - b\n      - c^'],
    ['  1. a\n  2. b^\n  3. c', '  1. a\n     1. b^\n  2. c'],
    ['1. a\n    1. b\n    2. c^\n    3. d', '1. a\n    1. b\n       1. c^\n    2. d'],
  ])
  await list(OUT, [
    ['- a\n    - b^', '- a\n- b^'],
    ['- a\n   - b^', '- a\n- b^'],
    ['1. a\n    - b^', '1. a\n2. b^'],
    ['- a\n    - b\n        - c^\n    - d', '- a\n    - b\n    - c^\n    - d'],
  ])
  await list(endItem, [
    ['- a\n    - ^', '- a\n- ^'],
    ['  - a\n  - ^', '  - a\n\n^'],
    ['1. a\n    1. ^', '1. a\n2. ^'],
  ])
})

test('`- ` below a numbered item goes to its place there', async () => {
  await list(putBelow, [
    ['1. one\n2. - ^', '1. one\n   - ^'],
    ['1. one\n2. * ^', '1. one\n   * ^'],
    ['10. one\n11. + ^', '10. one\n    + ^'],
    ['> 1. one\n> 2. - ^', '> 1. one\n>    - ^'],
    ['- top\n  1. one\n  2. - ^', '- top\n  1. one\n     - ^'],
    // Below the ones that are there.
    ['1. one\n   - a\n2. - ^', '1. one\n   - a\n   - ^'],
    ['1. one\n     - a\n2. - ^', '1. one\n     - a\n     - ^'],
    // Those that were its own come after it.
    ['1. one\n2. - ^\n   - a', '1. one\n   - ^\n   - a'],
    ['1. one\n2. - ^\n3. three\n4. four\n9. nine', '1. one\n   - ^\n2. three\n3. four\n9. nine'],
    ['8. a\n9. - ^\n10. b\n    - in b', '8. a\n   - ^\n9. b\n   - in b'],
    // By hand, with too few spaces.
    ['1. one\n  - ^', '1. one\n   - ^'],
    ['1. one\n - ^', '1. one\n   - ^'],
    ['1. one\n  - ^words', '1. one\n   - ^words'],
    ['1. one\n   - a\n  - ^', '1. one\n   - a\n   - ^'],
    ['1. one\n   - a\n     - b\n * ^', '1. one\n   - a\n     - b\n   * ^'],
    ['1. one\n  - ^\n2. two', '1. one\n   - ^\n2. two'],
    ['100. one\n    - ^', '100. one\n     - ^'],
    ['> 1. one\n>   - ^', '> 1. one\n>    - ^'],
    ['- top\n  1. one\n    - ^', '- top\n  1. one\n     - ^'],
    // It stays: there is none before it, it has words, it is where it should be, or beside others.
    ['1. - ^', null],
    ['1. one\n2. - ^words', null],
    ['1. one\n- ^', null],
    ['1. one\n   - ^', null],
    ['1. one\n\n  - ^', null],
    ['- one\n - ^', null],
    ['1. one\n  - a\n  - ^', null],
    ['1. one\n  - ^\n  - a', null],
    ['words\n  - ^', null],
    ['1. one\n```\n  - ^\n```', null],
  ])
})

test('a mark right below words, which is no item before it has some, goes in and out like one', async () => {
  await list(endItem, [
    ['1. one\n   - ^', '1. one\n2. ^'],
    ['1. one\n   - ^\n2. two', '1. one\n2. ^\n3. two'],
    ['> 1. one\n>    - ^', '> 1. one\n> 2. ^'],
    ['words\n- ^', null],
  ])
  await list(OUT, [['1. one\n   - ^', '1. one\n2. ^']])
  await list(INTO, [['1. one\n   - ^', '1. one\n   - ^'], ['words\n- ^', null]])
})

test('a list that begins with another number than 1 is one like any other', async () => {
  await list(endItem, [['  - b\n2. ^', '  - b\n\n^'], ['  - b\n2. two\n3. ^', '  - b\n2. two\n\n^']])
  await list(INTO, [['- b\n2. two\n3. t^hree\n4. four', '- b\n2. two\n   1. t^hree\n3. four'], ['- b\n2. t^wo', '- b\n2. t^wo']])
})

test('Backspace takes the mark of an empty item with the room before it', async () => {
  await list(dropMark, [
    ['1. one\n   - a\n   - ^', '1. one\n   - a\n^'],
    ['1. one\n   - ^', '1. one\n^'],
    ['- a\n  - [ ] ^\n- b', '- a\n^\n- b'],
    ['- ^', '^'],
    ['1. a\n2. ^', '1. a\n^'],
    ['> - a\n>   - ^', '> - a\n> ^'],
    ['- ^a', null],
    ['- a^', null],
    ['-^ ', null],
    ['- - ^', null],
    ['```\n  - ^\n```', null],
  ])
})

test('numbers go on where they did, and the person\'s own stay', async () => {
  await list(INTO, [
    ['1. a\n2. b^\n4. c\n7. d', '1. a\n   1. b^\n4. c\n7. d'],
    ['1. a\n2. b^\n3. c\n7. d\n8. e', '1. a\n   1. b^\n2. c\n7. d\n8. e'],
  ])
  await list(OUT, [
    ['1. a\n   - b^\n5. z\n9. y', '1. a\n2. b^\n5. z\n9. y'],
    ['1. a\n   - b^\n2. z\n9. y', '1. a\n2. b^\n3. z\n9. y'],
    ['1. a\n   - b^\n1. z\n1. y', '1. a\n1. b^\n1. z\n1. y'],
    // A number that gets longer takes along what is below it.
    ['8. a\n   - b^\n9. c\n   - in c', '8. a\n9. b^\n10. c\n    - in c'],
  ])
})

test('what comes after an item that goes out is in it then', async () => {
  await list(OUT, [
    ['9. a\n   - b^\n   - c', '9. a\n10. b^\n    - c'],
    ['9. a\n   - b^\n     words\n   - c\n     - d', '9. a\n10. b^\n    words\n    - c\n      - d'],
    ['- a\n  - b^\n  - c', '- a\n- b^\n  - c'],
    ['- a\n  1. b\n  2. c^\n  3. d\n  4. e', '- a\n  1. b\n- c^\n  1. d\n  2. e'],
    ['- a\n  - b^\n    - x\n  - c', '- a\n- b^\n  - x\n  - c'],
    ['9. a\n   - b^\n\n   text of a\n10. c', '9. a\n10. b^\n\n    text of a\n11. c'],
    ['99. a\n    - b^\n\n    text of a\n100. c', '99. a\n100. b^\n\n     text of a\n101. c'],
    ['- a\n  - b^\n  - c\n\n  ```\n  code\n    more\n  ```', '- a\n- b^\n  - c\n\n  ```\n  code\n    more\n  ```'],
  ])
})

/** The words of each item, and how many it is in; those of a paragraph (`p`) in one too. */
const outline = (state) => {
  const all = []
  syntaxTree(state).iterate({
    enter(n) {
      const [own] = /^p\d+/.exec(state.sliceDoc(n.from, n.to)) ?? []
      if (n.name !== 'ListItem' && (n.name !== 'Paragraph' || own === undefined)) return
      let depth = 0
      for (let up = n.node.parent; up !== null; up = up.parent) if (up.name === 'ListItem') depth++
      all.push({ word: n.name === 'Paragraph' ? own : /w\d+/.exec(state.sliceDoc(n.from, n.to))?.[0], depth })
    },
  })
  return all
}

test('any list: an item goes one level with all that is in it, and no other one goes anywhere', async () => {
  for (let seed = 1; seed <= 4000; seed++) {
    const luck = chance(seed * 7919)
    const quote = luck.one(['', '', '> '])
    const lines = []
    // A list below words begins with 1, or it is words too.
    /** The column of the marks at each level, of its words, and what its list is. */
    const levels = []
    let column = luck.one([0, 0, 0, 2])
    for (let n = 0; n < 2 + luck.next(9); n++) {
      const depth = luck.next(Math.min(levels.length, 3) + 1)
      levels.length = Math.min(levels.length, depth + 1)
      if (levels[depth] === undefined) {
        if (depth > 0) column = levels[depth - 1].words + luck.next(4 - (levels[depth - 1].words - levels[depth - 1].column) % 3)
        const number = depth > 0 ? 1 : luck.one([1, 1, 8, 9, 98])
        levels[depth] = { column, sign: luck.one(['-', '*', '.', '.']), number, step: luck.one([1, 1, 1, 0, 3]) }
      }
      const at = levels[depth]
      const mark = at.sign === '.' ? `${at.number}.` : at.sign
      const gap = luck.one([' ', ' ', ' ', ' ', '\t'])
      at.number += at.step
      const lead = `${quote}${' '.repeat(at.column)}${mark}${gap}`
      at.words = countColumn(lead, 4) - quote.length
      lines.push(`${lead}w${n}`)
      if (luck.next(5) === 0) lines.push(`${quote}${' '.repeat(at.words)}more`)
      if (luck.next(5) === 0) {
        // A paragraph of its own, in this item or in one that it is in.
        levels.length = 1 + luck.next(depth + 1)
        lines.push(quote.trimEnd(), `${quote}${' '.repeat(levels.at(-1).words)}p${n}`, quote.trimEnd())
      }
    }
    const text = lines.join('\n')
    const from = luck.next(text.length + 1)
    const head = luck.next(2) === 0 ? from : luck.next(text.length + 1)
    const state = (await stateOf(text)).update({ selection: { anchor: from, head } }).state
    const out = luck.next(2) === 0
    const was = outline(state)
    const { main } = state.selection
    const last = state.doc.lineAt(main.to)
    const chosen = was.filter(({ word }) => {
      if (word.startsWith('p')) return false
      const line = state.doc.lineAt(text.search(new RegExp(`${word}\\b`)))
      return line.to >= main.from && line.from <= main.to && (main.empty || line.number !== last.number || last.from !== main.to)
    }).map((x) => x.word)
    // The model: only depths change.
    const want = was.map((x) => ({ ...x }))
    for (let i = 0; i < want.length; i++) {
      if (!chosen.includes(want[i].word)) continue
      const own = was[i].depth
      let end = i + 1
      while (end < want.length && was[end].depth > own) end++
      const now = want[i].depth
      const above = want.slice(0, i).findLast((x) => x.depth <= now)
      if (out ? now > 0 : above?.depth === now && above.word.startsWith('w')) for (let k = i; k < end; k++) want[k].depth += out ? -1 : 1
      i = end - 1
    }
    const done = moveItems(state, out)
    assert.equal(done === null, chosen.length === 0, `${seed}\n${shown(state)}`)
    if (done === null) continue
    const next = parsedTo(state.update(done).state, done.changes.newLength)
    const said = `${seed} ${out ? 'out' : 'in'}\n${shown(state)}\n=>\n${shown(next)}`
    assert.deepEqual(outline(next), want, said)
    const words = (t) => t.replace(/^[\s>]*(?:[-*]|\d+\.)?[ \t]*/gm, '')
    assert.equal(words(next.doc.toString()), words(text), said)
  }
})

test('a long list goes at once, and not item by item', async () => {
  const state = await stateOf(`- first\n${'- words\n'.repeat(5000)}`)
  const start = performance.now()
  const done = moveItems(state.update({ selection: { anchor: 0, head: state.doc.length } }).state, false)
  // Item by item it took a minute.
  assert.ok(performance.now() - start < 3000)
  assert.equal(done.changes.newLength, state.doc.length + 2 * 5000)
})

// ── Quotes and headings ──

const after = async (run, marked) => {
  const state = await stateAt(marked)
  const done = run(state)
  return done === null ? null : shown(state.update(done).state)
}

test('Enter on an empty line of a quote ends it', async () => {
  for (const [from, to] of [
    ['> a\n> ^', '> a\n\n^'],
    ['> a\n>^', '> a\n\n^'],
    ['> a\n>\n> ^', '> a\n>\n^'],
    ['> a\n> ^\n> b', '> a\n\n^\n> b'],
    ['> [!NOTE] T\n> x\n> ^', '> [!NOTE] T\n> x\n\n^'],
    ['> > a\n> > ^', '> > a\n>\n> ^'],
    ['- > a\n  > ^', '- > a\n\n  ^'],
    ['> ^', '^'],
    ['> a^', null],
    ['> ```\n> > ^\n> ```', null],
    ['```\n> ^\n```', null],
    ['> - ^', null],
  ]) assert.equal(await after(endQuote, from), to, JSON.stringify(from))
})

test('Backspace before the words of a heading makes them plain', async () => {
  for (const [from, to] of [
    ['## ^Head', '^Head'],
    ['a\n\n###### ^Head ##\n\nb', 'a\n\n^Head\n\nb'],
    ['> # ^Head', '> ^Head'],
    ['## ^', '^'],
    ['## H^ead', null],
    ['^## Head', null],
    ['^Head\n===', null],
    ['```\n# ^a\n```', null],
  ]) assert.equal(await after(plainHeading, from), to, JSON.stringify(from))
})

test('a line of dashes is known by its columns', () => {
  for (const [text, width] of [['---\\|---', 2], ['\\|---\\|---\\|', 2], ['\\| - \\| - \\|', 2], ['---', 1], ['\\|--\\|', 1]]) {
    assert.ok(isRule(text, width), text)
  }
  for (const [text, width] of [['---', 2], ['---\\|---', 3], ['-', 1], ['', 1], [':--\\|---', 2], ['a\\|---', 2], ['\\|\\|', 1]]) {
    assert.ok(!isRule(text, width), text)
  }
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
