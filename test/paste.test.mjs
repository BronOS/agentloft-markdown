// What is pasted, as plain functions: cells, places in the text, links. What the clipboard's HTML says is in `test/page/paste.mjs`, since
// only a browser reads it. `«` and `»` are the ends of what is selected, `^` is the caret.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as sdk from '/sdk/1/editor.js'
import { stateOf } from '../testkit/node.mjs'
import { MOST_CELLS } from '../view/big.js'
import { meaningOf } from '../view/links.js'
import { refs } from '../view/live/refs.js'
import { gridOf, linkOver, tableIn } from '../view/paste.js'
import { textAt } from '../view/near.js'
import { linksAt, linkTo, picturesOf } from '../view/saving.js'
import { fromSource, parsedTo, tableAt } from '../view/tables/edits.js'
import { tables } from '../view/tables/found.js'

const { syntaxTree } = sdk.language

async function stateAt(marked, more = []) {
  const [a, b] = [marked.search(/[«^]/), marked.replace(/[«^]/, '').indexOf('»')]
  const state = await stateOf(marked.replace(/[«»^]/g, ''), more)
  return state.update({ selection: { anchor: a, head: b < 0 ? a : b } }).state
}
const withCaret = (doc, at) => `${doc.toString().slice(0, at)}^${doc.toString().slice(at)}`

const cell = (words, wide = 1, high = 1) => ({ words, wide, high })

test('merged cells have their words in the first place, and nothing is left at the ends', () => {
  assert.deepEqual(gridOf([[cell('a', 2), cell('b')], [cell('c'), cell('d'), cell('e')]]), [['a', '', 'b'], ['c', 'd', 'e']])
  assert.deepEqual(gridOf([[cell('a', 1, 2), cell('b')], [cell('c')]]), [['a', 'b'], ['', 'c']])
  assert.deepEqual(gridOf([[cell('a', 2, 2), cell('b')], [cell('c')], [cell('d')]]), [['a', '', 'b'], ['', '', 'c'], ['d', '', '']])
  // Down to the end, and further than there are rows.
  assert.deepEqual(gridOf([[cell('a', 1, 0), cell('b')], [cell('c')]]), [['a', 'b'], ['', 'c']])
  assert.deepEqual(gridOf([[cell('a', 1, 99), cell('b')], [cell('c')]]), [['a', 'b'], ['', 'c']])
  assert.deepEqual(gridOf([[cell('a'), cell('b'), cell('')], [cell('c'), cell(''), cell('')], [cell('', 3)]]), [['a', 'b'], ['c', '']])
  assert.deepEqual(gridOf([[cell(''), cell('')]]), [])
  // A row that is not seen has its cells, and what goes on below it does; none goes on into the next part of the table.
  const about = (ends, hidden = []) => (r) => ({ end: ends[r], seen: !hidden.includes(r) })
  assert.deepEqual(gridOf([[cell('A', 1, 3), cell('1')], [cell('2')], [cell('3')], [cell('B'), cell('4')]], about([4, 4, 4, 4], [1])),
    [['A', '1'], ['', '3'], ['B', '4']])
  for (const high of [0, 2, 9]) {
    assert.deepEqual(gridOf([[cell('A', 1, high), cell('B')], [cell('1'), cell('2')]], about([1, 2])), [['A', 'B'], ['1', '2']])
  }
  // Too many, and that is known before they are all made.
  assert.equal(gridOf(Array.from({ length: 1000 }, () => Array.from({ length: 1000 }, () => cell('x', 1000, 1000)))), null)
  assert.equal(gridOf(Array.from({ length: 10_001 }, () => [cell('x'), cell('y')])), null)
  // No more than a file may have that opens in Live.
  assert.equal(gridOf(Array.from({ length: MOST_CELLS / 2 }, () => [cell('x'), cell('y')]))?.length, MOST_CELLS / 2)
  assert.equal(gridOf(Array.from({ length: MOST_CELLS / 2 + 1 }, () => [cell('x'), cell('y')])), null)
})

const TWO = { title: '', cells: [['a', 'b'], ['c', 'd']] }
const LINES = ['| a | b |', '|---|---|', '| c | d |']
const pasted = async (marked, sheet = TWO) => {
  const state = await stateAt(marked)
  const done = tableIn(state, sheet)
  return done && withCaret(state.update({ changes: done.changes }).newDoc, done.caret)
}

test('a table has lines of its own, in the quote or the item that one is in, and one types on below it', async () => {
  const T = LINES.join('\n')
  assert.equal(await pasted('^'), `${T}\n^`)
  assert.equal(await pasted('One\n\n^\n\nTwo'), `One\n\n${T}\n^\nTwo`)
  assert.equal(await pasted('One\n^\nTwo'), `One\n\n${T}\n^\nTwo`)
  assert.equal(await pasted('One ^two'), `One\n\n${T}\n^\ntwo`)
  assert.equal(await pasted('One «gone» two'), `One\n\n${T}\n^\ntwo`)
  assert.equal(await pasted('«All\n\nof it»'), `${T}\n^`)
  assert.equal(await pasted('# Head^\n\nMore'), `# Head\n\n${T}\n^\nMore`)
  assert.equal(await pasted('> One\n> ^'), `> One\n>\n> ${LINES.join('\n> ')}\n> ^`)
  assert.equal(await pasted('> ^\n> Two'), `> ${LINES.join('\n> ')}\n> ^\n> Two`)
  assert.equal(await pasted('- ^'), `- ${LINES.join('\n  ')}\n^`)
  assert.equal(await pasted('- one^\n- two'), `- one\n\n  ${LINES.join('\n  ')}\n^\n- two`)
  assert.equal(await pasted('10. one\n    goes on^'), `10. one\n    goes on\n\n    ${LINES.join('\n    ')}\n^`)
  assert.equal(await pasted('^', { ...TWO, title: 'Costs' }), `Costs\n\n${T}\n^`)
  assert.equal(await pasted(`«${T}»\n\nMore`), `${T}\n^\nMore`)
  assert.equal(await pasted('^', { title: '', cells: [['a', 'b']] }), '| a | b |\n|---|---|\n^')
})

/** Places that a block would cut in two. */
const CUT = ['a `co^de` b', '[b](x^y.md)', '[b](^xy.md)', '[b]^(xy.md)', '[b](x.md "a^b")', '![a^b](x.png)', 'a <!-- ^ --> b', 'a <b cl^ass="x">',
  '<https://x.exa^mple>', 'https://x.exa^mple', '[a]: x^y.md']

test('no picture where it would only be text; beside it and in the words of a link there is one', async () => {
  const of = async (marked) => {
    const state = await stateAt(marked)
    const { from, to } = state.selection.main
    return textAt(state, from, to)
  }
  for (const marked of [...CUT, '```\n^\n```', '---\nname: ^\n---\n']) assert.notEqual(await of(marked), null, marked)
  assert.equal(await of('| a | b |\n|---|---|\n| `c^d` | e |'), 'code')
  assert.equal(await of('a `b «c` d» e'), 'code')
  for (const marked of ['a ^`code` b', 'a `code`^ b', 'a «`code`» b', '[a^b](x.md)', '[b](x.md)^', '^![a](x.png)', '«```\ncode\n```»', '**a^b**',
    '| a | b |\n|---|---|\n| c^ | e |']) assert.equal(await of(marked), null, marked)
})

test('no table in code, in another table, or in the properties', async () => {
  for (const marked of ['```\n^\n```', '```\na^', '    code^', '| a | b |\n|---|---|\n| c^ | d |', '|«a | b |\n|---|---|\n| c | d |\n\nMore»',
    '---\nname: ^\n---\n', '<!-- ^ -->', '<pre>\n^\n</pre>', ...CUT, 'a «b `c» d` e', 'a `b «c` d» e']) assert.equal(await pasted(marked), null, marked)
})

test('a cell says what it said in the sheet', async () => {
  const words = ['a|b', 'a\\|b', 'a\\\\|b', 'two\nlines', 'C:\\dir\\', '\\', '|', '`x|y`', '"quoted"', '  spaces  ', '- item', '# head', '---', ':-:', '=1+2', '']
  const cells = [words.map((_, n) => `h${n}`), words, words.toReversed()]
  const state = await stateAt('^')
  const done = tableIn(state, { title: '', cells })
  assert.ok(done)
  const next = state.update({ changes: done.changes }).state
  const table = tableAt(parsedTo(next, next.doc.length) ?? next, 0)
  assert.deepEqual(table?.rows.map((row) => row.cells.map((c) => c.text)).map((row) => row.length), [16, 16, 16])
  // A `\` before a pipe is written twice, and reads as one.
  const says = (text) => fromSource(text).replaceAll('\\\\|', '\\|')
  assert.deepEqual(table?.rows[1]?.cells.map((c) => says(c.text)).filter((_, n) => n !== 2), words.map((w) => w.trim()).filter((_, n) => n !== 2))
})

/** Numbers that look random and are the same each time. */
function chance(seed) {
  let x = seed
  const next = (most) => {
    x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0
    return (x >>> 8) % most
  }
  return { next, one: (all) => all[next(all.length)] }
}
const PIECES = ['one', 'two', ' ', '**bold**', '`code`', '\n', '\n\n', '\n- ', '\n  - ', '\n> ', '\n1. ', '\n# ', '\n- [ ] ', '\n> - ', '\n  ', '|',
  '\n\n| x | y |\n|---|---|\n| z | |\n\n', '\n```\ncode\n```\n', '\n---\n', '[l](u.md)', '\n    ', '\n<div>\n', '\\']

test('any text, anything selected: either no table, or all of it and the text around it as it was', async () => {
  let made = 0
  for (let seed = 1; seed <= 5000; seed++) {
    const luck = chance(seed * 7919)
    const text = Array.from({ length: 1 + luck.next(9) }, () => luck.one(PIECES)).join('')
    const from = luck.next(text.length + 1)
    const to = luck.next(3) > 0 ? from : from + luck.next(text.length + 1 - from)
    const state = (await stateOf(text)).update({ selection: { anchor: from, head: to } }).state
    const cells = Array.from({ length: 1 + luck.next(3) }, (_, r) => ['p', 'q', 'r'].map((c) => (luck.next(4) === 0 && r > 0 ? '' : `${c}${r}`)))
    const done = tableIn(state, { title: '', cells })
    if (done === null) continue
    made++
    const then = state.update({ changes: done.changes, selection: { anchor: done.caret } })
    const next = parsedTo(then.state, then.newDoc.length) ?? then.state
    const said = `${seed}\n${JSON.stringify(text.slice(0, from))} ${JSON.stringify(text.slice(from, to))} ${JSON.stringify(text.slice(to))}\n=>\n${next.doc}`
    const found = tableAt(next, next.doc.toString().indexOf('| p0'))
    assert.deepEqual(found?.rows.map((row) => row.cells.map((c) => c.text)), cells, said)
    const bare = (t) => t.replace(/[\s>]/g, '')
    const all = bare(next.doc.toString())
    assert.ok(all.startsWith(bare(text.slice(0, from))) && all.endsWith(bare(text.slice(to))), said)
    // The caret is on a line of its own, right below.
    const line = next.doc.lineAt(done.caret)
    assert.ok(line.number === next.doc.lineAt(found?.to ?? 0).number + 1 && /^[\s>]*$/.test(line.text), said)
  }
  assert.ok(made > 3000, `${made}`)
})

test('an address over words makes a link of them', async () => {
  const over = async (marked, address) => {
    const state = await stateAt(marked)
    const { from, to } = state.selection.main
    const change = linkOver(state, from, to, address)
    return change && state.update({ changes: change }).newDoc.toString()
  }
  const URL = 'https://x.example/a'
  assert.equal(await over('some «words» here', URL), `some [words](${URL}) here`)
  assert.equal(await over('some« words »here', `${URL}\n`), `some [words](${URL}) here`)
  assert.equal(await over('| «a» | b |\n|---|---|\n| c | d |', `${URL}?a|b`), `| [a](${URL}?a%7Cb) | b |\n|---|---|\n| c | d |`)
  assert.equal(await over('«**bold** words»', 'www.x.example'), '[**bold** words](https://www.x.example)')
  assert.equal(await over('«a»', 'mailto:a@x.example'), '[a](mailto:a@x.example)')
  assert.equal(await over('«a»', `${URL}_(b)`), `[a](${URL}_(b))`)
  assert.equal(await over('«a»', `${URL})b(`), `[a](${URL}%29b%28)`)
  assert.equal(await over('«a»', `${URL}\\<b>`), `[a](${URL}%5C%3Cb%3E)`)
  // The mark of a line stays what it is.
  for (const mark of ['# ', '- ', '1. ', '- [ ] ', '> ', '> - ', '> [!note] ']) assert.equal(await over(`«${mark}one»`, URL), `${mark}[one](${URL})`)
  assert.equal(await over('«# one #»', URL), `# [one](${URL}) #`)
  assert.equal(await over('see «1. one»', URL), `see [1. one](${URL})`)
  for (const [marked, address] of [
    ['a^b', URL], ['«a»', 'words'], ['«a»', `${URL} and more`], ['«a»', 'javascript:alert(1)'], ['«a»', '/etc/passwd'], ['«a»', 'file:///x'],
    ['`«a»`', URL], ['```\n«a»\n```', URL], ['[«a»](b.md)', URL], ['«a\n\nb»', URL], ['**«a** b»', URL], ['«a]»', URL], ['« »', URL],
    ['«https://y.example»', URL], ['«[a](b.md) c»', URL], ['| «a | b» |\n|---|---|', URL],
  ]) {
    const out = await over(marked, address)
    // Marks that cross are only signs, and a link may have them.
    if (marked !== '**«a** b»') assert.equal(out, null, `${marked} ${address}`)
  }
})

test('nor in a link whose address stands on a line of its own', async () => {
  const over = async (marked) => {
    const state = await stateAt(marked, [refs])
    const { from, to } = state.selection.main
    return linkOver(state, from, to, 'https://x.example')
  }
  for (const link of ['[«Words»][id]', '[«id»][]', '[«id»]', '[some «Words»][id]', '![«Words»][id]']) {
    assert.equal(await over(`${link} more\n\n[id]: guide.md`), null, link)
  }
  // Brackets that go nowhere are only signs.
  assert.equal((await over('[«Words»][none]'))?.insert, '[Words](https://x.example)')
})

test('the link to a picture names its file, whatever the name', () => {
  assert.equal(linkTo('images/pasted.png', 'Pasted picture'), '![Pasted picture](images/pasted.png)')
  assert.equal(linkTo('images/a (1) b%20#?.png', 'a (1)'), '![a (1)](images/a%20%281%29%20b%2520%23%3F.png)')
  assert.equal(linkTo('images/x.png', 'a]b|c\nd'), '![a\\]b\\|c d](images/x.png)')
  for (const name of ['a b.png', 'a(b.png', 'a)b.png', '50%.png', 'a%20b.png', '#1.png', 'a?b.png', 'снимок.png', '<a>.png', 'a:12.png', '`a*b_.png', "it's.png"]) {
    const path = `images/${name}`
    const [, address = ''] = /\]\((.*)\)$/.exec(linkTo(path, 'x')) ?? []
    const means = meaningOf(address)
    assert.equal(means?.kind === 'file' && means.path, path)
  }
})

test('a picture is meant when nothing else is to read', () => {
  const data = (types, text = '') => ({ files: types.map(([name, type]) => ({ name, type })), getData: (kind) => (kind === 'text/plain' ? text : '') })
  const shot = ['image.png', 'image/png']
  const count = (d, html = '') => picturesOf(d, () => html).length
  assert.equal(count(data([shot])), 1)
  assert.equal(count(data([shot], 'a\tb')), 0)
  assert.equal(count(data([shot]), 'words of a page'), 0)
  assert.equal(count(data([['one.png', 'image/png'], ['two.jpg', 'image/jpeg']], 'one.png\ntwo.jpg')), 2)
  assert.equal(count(data([['one.png', 'image/png']], '/some/where/one.png')), 1)
  assert.equal(count(data([['one.pdf', 'application/pdf']], 'one.pdf')), 0)
})

test('links to pictures get lines of their own, and in a cell they stay in it', async () => {
  const put = async (marked, links = ['![a](a.png)'], c = undefined) => {
    const state = await stateAt(marked, [tables])
    const { from, to } = state.selection.main
    const { changes, caret } = linksAt(state, { from, to, ...(c === undefined ? {} : { c }) }, links)
    return withCaret(state.update({ changes }).newDoc, caret)
  }
  const A = '![a](a.png)'
  assert.equal(await put('^'), `${A}^`)
  assert.equal(await put('One^'), `One\n${A}^`)
  assert.equal(await put('One ^two'), `One\n${A}^\ntwo`)
  assert.equal(await put('One «gone» two'), `One\n${A}^\ntwo`)
  assert.equal(await put('> One^', [A, '![b](b.png)']), `> One\n> ${A}\n> ![b](b.png)^`)
  assert.equal(await put('- ^'), `- ${A}^`)
  assert.equal(await put('- one^\n- two'), `- one\n  ${A}^\n- two`)
  assert.equal(await put('| a | b |\n|---|---|\n| c | d |\n^'), `| a | b |\n|---|---|\n| c | d |\n\n${A}^`)
  assert.equal(await put('| a | b |\n|---|---|\n| c^ | d |'), `| a | b |\n|---|---|\n| c ${A}^ | d |`)
  assert.equal(await put('| a | b |\n|---|---|\n| one «two» three | d |'), `| a | b |\n|---|---|\n| one ${A}^ three | d |`)
  assert.equal(await put('| a | b |\n|---|---|\n| ^ | d |', [A, A]), `| a | b |\n|---|---|\n| ${A} ${A}^ | d |`)
  assert.equal(await put('| a | b |\n|---|---|\n| c^ |', [A], 1), `| a | b |\n|---|---|\n| c | ${A}^ |`)
  // A whole table that is selected goes, also with more; of a part of it nothing does.
  const T = '| a | b |\n|---|---|\n| c | d |'
  assert.equal(await put(`«${T}»`), `${A}^`)
  assert.equal(await put(`«${T}\n\nMore words»`), `${A}^`)
  assert.equal(await put(`One\n\n«${T}\n\nMore» words`), `One\n\n${A}^\nwords`)
  assert.equal(await put(`«One\n\n${T}»`), `${A}^`)
  assert.equal(await put(`«One\n\n${T.replace('c', 'c»')}\n\nTwo`), `One\n\n${T.replace('c', `c ${A}^`)}\n\nTwo`)
  // In Source the table is its lines.
  const state = await stateAt('| a | b |\n|---|---|\n| c^ | d |')
  const { changes, caret } = linksAt(state, state.selection.main, [A])
  assert.equal(withCaret(state.update({ changes }).newDoc, caret), `| a | b |\n|---|---|\n| c ${A}^ | d |`)
  assert.ok(syntaxTree(await stateOf(A)).toString().includes('Image'))
})
