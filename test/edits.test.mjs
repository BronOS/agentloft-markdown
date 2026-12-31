// A table's edits: text in, text out. After each one the text is parsed again, as the editor does it.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as sdk from '/sdk/1/editor.js'
import { stateOf } from '../testkit/node.mjs'
import {
  addColumn, addRow, alignColumn, around, cellAfter, deleteColumn, deleteRow, endOf, fromSource, lineUp, mended, moveColumn, moveRow, readLines,
  setCell, tableAt, tableFromCells, tableFromHeader, toSource, widthOf,
} from '../view/tables/edits.js'

const { syntaxTree } = sdk.language

/** The first table of a text. */
const tableOf = (state) => {
  for (let n = 1; n <= state.doc.lines; n++) {
    const table = tableAt(state, state.doc.line(n).from)
    if (table !== null) return table
  }
  return null
}
/** What one sees of a table: as many cells in each row as the header has. */
const grid = ({ rows, width }) => rows.map((r) => Array.from({ length: width }, (_, c) => r.cells[c]?.text ?? ''))
const read = async (text) => {
  const state = await stateOf(text)
  return { state, table: tableOf(state) }
}
/** The text after an edit: `edit` gets the table and the state. */
const after = async (text, edit) => {
  const { state, table } = await read(text)
  return state.update({ changes: edit(table, state) }).state.doc.toString()
}
const cells = async (text) => grid((await read(text)).table)

// ── Reading ──

test('a table is read with its cells as the parser has them', async () => {
  const table = [
    ['| a | b |\n|---|---|\n| c | d |', [['a', 'b'], ['c', 'd']]],
    // A pipe with a `\`, also in code; in code without one it ends the cell; two of them are a `\` of its own.
    ['| a | b |\n|---|---|\n| `x\\|y` | c \\| d |\n| `x|y` |\n| e\\\\|f |',
      [['a', 'b'], ['`x\\|y`', 'c \\| d'], ['`x', 'y`'], ['e\\\\', 'f']]],
    // Without outer pipes, short and long rows.
    ['a | b\n--- | ---\nc | d | e\nf', [['a', 'b'], ['c', 'd'], ['f', '']]],
    ['| a |  |\n|---|---|\n||x|\n|  |  |\n|', [['a', ''], ['', 'x'], ['', ''], ['', '']]],
    ['a|b\n-|-\n c|d ', [['a', 'b'], ['c', 'd']]],
    // In a quote, in a list, in both, and a row that lacks the quote's mark.
    ['> | a | b |\n> |---|---|\n> | c |\nd | e', [['a', 'b'], ['c', ''], ['d', 'e']]],
    ['- | a | b |\n  |---|---|\n  | c | d |', [['a', 'b'], ['c', 'd']]],
    ['> 1. x\n>\n>    | a | b |\n>    |---|---|\n>    | c | d |', [['a', 'b'], ['c', 'd']]],
    ['text\n| a |\n|---|\n| c |\n\n| other |', [['a'], ['c']]],
    // A space that is no space to the parser.
    ['| a | b |\n|---|---|\n|\u00a0| \\', [['a', 'b'], ['\u00a0', '\\']]],
  ]
  for (const [text, want] of table) assert.deepEqual(await cells(text), want, text)
})

test('the places of cells: an empty one is after its first space', async () => {
  const { state, table } = await read('> | a |  b\\| | |\n> |:-:|--:|:--|\n> |x||   | y |  ')
  const places = table.rows.map((r) => r.cells.map((c) => [state.sliceDoc(c.start, c.from), c.text, state.sliceDoc(c.to, c.end)]))
  assert.deepEqual(places, [
    [[' ', 'a', ' '], ['  ', 'b\\|', ' '], [' ', '', '']],
    [['', 'x', ''], ['', '', ''], [' ', '', '  '], [' ', 'y', ' ']],
  ])
  assert.deepEqual(table.align, ['center', 'right', 'left'])
  assert.deepEqual(table.rows.map((r) => [r.open, r.close]), [[true, true], [true, true]])
  assert.equal(state.sliceDoc(table.from, table.to), state.sliceDoc(2, state.doc.length))
})

test('what is no table is none', async () => {
  const none = ['a | b', '| a | b |\n|---|', '```\n| a |\n|---|\n```', '| a | b |\n|---|---| ']
  for (const text of none) assert.equal((await read(text)).table, null, text)
  const { state } = await read('| a |\n|---|\n\ntext')
  assert.equal(tableAt(state, state.doc.length), null)
})

// ── The text of a cell ──

test('words into a cell and out of it', () => {
  for (const [words, source] of [
    ['a | b', 'a \\| b'], ['|', '\\|'], ['||', '\\|\\|'], ['a\nb\r\nc\rd', 'a<br>b<br>c<br>d'], ['C:\\x', 'C:\\x'],
    ['a\\\\|b', 'a\\\\\\|b'], ['', ''],
  ]) {
    assert.equal(toSource(words), source)
    assert.equal(fromSource(source), words.replace(/\r\n?/g, '\n'))
    assert.equal(toSource(source), source, 'twice is once')
  }
  assert.equal(toSource('a\\|b'), 'a\\|b')
  assert.equal(toSource('C:\\\nb'), 'C:\\ <br>b')
  assert.equal(fromSource('a<BR/>b<br >c\\<br>'), 'a\nb\nc\\<br>')
})

test('a cell gets another text, and only its own characters change', async () => {
  const text = '|  one |two|\n|---|---|\n| | x\\|y  |\n|'
  assert.equal(await after(text, (t) => setCell(t, 0, 0, 'ones')), text.replace('one', 'ones'))
  assert.equal(await after(text, (t) => setCell(t, 1, 0, 'a|b')), text.replace('| |', '| a\\|b |'))
  assert.equal(await after(text, (t) => setCell(t, 0, 1, '')), text.replace('two', ''))
  assert.equal(await after(text, (t) => setCell(t, 0, 1, 'end\\')), text.replace('two', 'end\\ '))
  // A row that is too short gets its cells.
  assert.equal(await after(text, (t) => setCell(t, 2, 1, 'z')), `${text}  | z |`)
  assert.equal(await after('a | b\n--- | ---\nc', (t) => setCell(t, 1, 1, 'd')), 'a | b\n--- | ---\nc | d')
  const { table } = await read(text)
  assert.deepEqual(setCell(table, 0, 0, 'ones'), [{ from: 6, to: 6, insert: 's' }])
  assert.deepEqual(setCell(table, 0, 0, 'one'), [])
  assert.deepEqual([setCell(table, 9, 0, 'a'), setCell(table, 0, 2, 'a'), setCell(table, 0, -1, 'a')], [[], [], []])
})

test('a row without outer pipes gets one only when it would be no row without it', async () => {
  const text = 'a | b\n--- | ---\nc | d'
  for (const word of ['- x', '1. x', '# x', '> x', '```', '***', '<div>', '===', '']) {
    const now = await after(text, (t) => setCell(t, 1, 0, word))
    assert.match(now, /\n\| .*\| d$/, word)
    assert.deepEqual(await cells(now), [['a', 'b'], [word, 'd']], word)
  }
  for (const word of ['x', '**x**', '2026', '`x`', '[x](y)', 'план', '表']) {
    assert.equal(await after(text, (t) => setCell(t, 1, 0, word)), text.replace('c', word))
  }
  assert.equal(await after(text, (t) => setCell(t, 0, 1, '')), 'a |  |\n--- | ---\nc | d')
})

// ── Rows ──

test('rows are added, deleted and moved as lines, with what a quote or a list puts before them', async () => {
  const text = '- | a | b |\n  |---|---|\n  |c|d|\n  | e |\nf | g\n\nend'
  assert.equal(await after(text, (t, s) => addRow(s, t, 1)), text.replace('  |c|', '  |  |  |\n  |c|'))
  assert.equal(await after(text, (t, s) => addRow(s, t, 2)), text.replace('  | e |', '  |  |  |\n  | e |'))
  assert.equal(await after(text, (t, s) => deleteRow(s, t, 1)), text.replace('  |c|d|\n', ''))
  assert.equal(await after(text, (t, s) => moveRow(s, t, 1, 2)), text.replace('  |c|d|\n  | e |', '  | e |\n  |c|d|'))
  assert.equal(await after(text, (t, s) => moveRow(s, t, 2, 1)), text.replace('  |c|d|\n  | e |', '  | e |\n  |c|d|'))
  const quote = '> | a |\n> |---|'
  assert.equal(await after(quote, (t, s) => addRow(s, t, 1)), `${quote}\n> |  |`)
  assert.equal(await after(`${quote}\n> | b |`, (t, s) => deleteRow(s, t, 1)), quote)
  const { state, table } = await read(text)
  // The header stays the header.
  for (const none of [
    addRow(state, table, 0), addRow(state, table, 5), deleteRow(state, table, 0), deleteRow(state, table, 4),
    moveRow(state, table, 0, 1), moveRow(state, table, 1, 0), moveRow(state, table, 1, 4), moveRow(state, table, 1, 1),
  ]) assert.deepEqual(none, [])
})

// ── Columns ──

test('columns are added, deleted and moved, and odd spaces stay', async () => {
  const text = '|a|  b |\n| --- |:-:|\n| c|\n| d | e | hidden |'
  assert.equal(await after(text, (t) => addColumn(t, 0)), '|  |a|  b |\n| --- | --- |:-:|\n|  | c|\n|  | d | e | hidden |')
  assert.equal(await after(text, (t) => addColumn(t, 1)), '|a|  |  b |\n| --- | --- |:-:|\n| c|\n| d |  | e | hidden |')
  assert.equal(await after(text, (t) => addColumn(t, 2)), '|a|  b |  |\n| --- |:-:| --- |\n| c|\n| d | e |  | hidden |')
  assert.equal(await after(text, (t) => deleteColumn(t, 0)), '|  b |\n|:-:|\n|\n| e | hidden |')
  assert.equal(await after(text, (t) => deleteColumn(t, 1)), '|a|\n| --- |\n| c|\n| d | hidden |')
  assert.equal(await after(text, (t) => moveColumn(t, 0, 1)), '|  b |a|\n|:-:| --- |\n|  | c|\n| e | d | hidden |')
  const { table } = await read(text)
  for (const none of [addColumn(table, 3), addColumn(table, -1), deleteColumn(table, 2), moveColumn(table, 0, 0), moveColumn(table, 0, 2),
    moveColumn(table, -1, 0)]) assert.deepEqual(none, [])
  assert.deepEqual(deleteColumn((await read('| a |\n|---|')).table, 0), [])
})

test('columns without outer pipes, down to a single one', async () => {
  const text = 'a | b\n--- | :-:\nc | - d\ne  '
  assert.equal(await after(text, (t) => addColumn(t, 0)), '|  | a | b\n--- | --- | :-:\n|  | c | - d\n|  | e  ')
  assert.equal(await after(text, (t) => addColumn(t, 2)), 'a | b |  |\n--- | :-: | ---\nc | - d |  |\ne  ')
  assert.equal(await after(text, (t) => moveColumn(t, 1, 0)), 'b | a\n:-: | ---\n| - d | c\n|  | e  ')
  // `a` above `---` would be a heading.
  assert.equal(await after(text, (t) => deleteColumn(t, 1)), '| a |\n| --- |\nc\ne  ')
  assert.equal(await after(text, (t) => deleteColumn(t, 0)), '| b |\n| :-: |\n| - d\n|  |  ')
  // Alone in its line `===` makes a heading, and `---` a rule.
  assert.equal(await after('a | b\n--- | ---\n=== | c\n--- | c', (t) => deleteColumn(t, 1)), '| a |\n| --- |\n| ===\n| ---')
  // A single dash at the start of a line makes a list, and spaces after the last pipe of the dashes make them no dashes.
  assert.equal(await after('a | b\n--- | -  ', (t) => moveColumn(t, 1, 0)), 'b | a\n| - | ---  ')
  assert.equal(await after('a | b\n--- | -  ', (t) => deleteColumn(t, 1)), '| a |\n| --- |')
})

test('a column is aligned by its colons alone', async () => {
  const dashes = async (was, side) => (await after(`| a |\n|${was}|`, (t) => alignColumn(t, 0, side))).split('|').at(-2)
  for (const [was, side, now] of [
    ['---', 'center', ':---:'], ['---', 'right', '---:'], ['---', 'left', '---'], [':---:', 'left', '-----'], ['---:', 'center', ':---:'],
    [':--', 'left', ':--'], [':--', 'right', '---:'], [' -------- ', 'center', ' :------: '], [':------:', 'right', '-------:'],
    ['-', 'center', ':-:'], ['----', 'center', ':---:'],
  ]) {
    assert.equal(await dashes(was, side), now, `${was} ${side}`)
    assert.equal((await read(`| a |\n|${now}|`)).table.align[0] ?? 'left', side)
  }
  assert.deepEqual(alignColumn((await read('| a |\n|---|')).table, 1, 'right'), [])
})

// ── Lined up ──

test('a table is lined up: wide letters take two places, those without a width none', async () => {
  for (const [text, width] of [
    ['abc', 3], ['表', 2], ['ﾊﾝ', 2], ['한글', 4], ['e\u0301', 1], ['🙂', 2], ['👩‍👩‍👧', 2], ['🇫🇷', 2], ['✔️', 2], ['✔', 1],
    ['план', 4], ['\u200b', 0], ['', 0], ['，', 2],
  ]) {
    assert.equal(widthOf(text), width, text)
  }
  assert.equal(await after('|Name|n|\n|:-|--------:|\n| 表 |  | hidden |\n|🙂 x\n||1234|  ', (t, s) => lineUp(s, t)), [
    '| Name | n    |',
    '| :--- | ---: |',
    '| 表   |      | hidden |',
    '| 🙂 x |      |',
    '|      | 1234 |  ',
  ].join('\n'))
})

test('a first word that begins a list or a heading with a space after it gets a pipe before it', async () => {
  const line = (t, s) => lineUp(s, t)
  assert.equal(await after('#|Name\n-|-\n1|foo', line), '| #   | Name\n| --- | ----\n| 1   | foo')
  for (const mark of ['1.', '1)', '+', '-', '*', '##']) {
    const text = `Rank|b\n-|-\n${mark}|x\ny|z`
    assert.deepEqual(await cells(await after(text, line)), [['Rank', 'b'], [mark, 'x'], ['y', 'z']], mark)
    const short = `a | b\n--- | ---\n${mark}`
    // `-` alone below the dashes is a list already.
    if ((await read(short)).table?.rows.length !== 2) continue
    assert.equal(await after(short, (t) => setCell(t, 1, 1, 'x')), short.replace(/.*$/, `| ${mark} | x`), mark)
  }
})

test('lined up without outer pipes, in a quote and in a list', async () => {
  const line = (t, s) => lineUp(s, t)
  assert.equal(await after('a|b\n-|-\nlong|c\nd', line), 'a    | b\n---- | ---\nlong | c\nd')
  assert.equal(await after('a|b\n-|-\n|x|c|', line), '| a   | b   |\n| --- | --- |\n| x   | c   |')
  assert.equal(await after('> - | a |\n>  |-|\n>     | b |\n', line), '> - | a   |\n>   | --- |\n>   | b   |\n')
  // Farther right the last line would be the list's, and a heading's.
  assert.equal(await after('> - + x|b\n>   --- | ---\n>   ===', line), '> - + x   | b\n>     --- | ---\n>   ===')
  // What is lined up stays as it is.
  const { state, table } = await read('> | a   |\n> | --- |\n> | b   |')
  assert.deepEqual(lineUp(state, table), [])
})

// ── New tables ──

test('a header row makes a table', async () => {
  const made = async (text) => {
    const state = await stateOf(text.replace('^', ''))
    return state.update({ changes: tableFromHeader(state, text.indexOf('^')) }).state.doc.toString()
  }
  assert.equal(await made('| Name | Status |^'), '| Name | Status |\n|---|---|\n|  |  |')
  assert.equal(await made('text\n| a |^\n\nend'), 'text\n| a |\n|---|\n|  |\n\nend')
  assert.equal(await made('> 1. | a \\| b | `c` |^'), '> 1. | a \\| b | `c` |\n>    |---|---|\n>    |  |  |')
  // The parser begins no table below a pipe of the same paragraph.
  assert.equal(await made('use `a|b` so:\n| Name |^'), 'use `a|b` so:\n\n| Name |\n|---|\n|  |')
  assert.equal(await made('> | x |\n> | a |^'), '> | x |\n>\n> | a |\n> |---|\n> |  |')
  assert.equal(await made('a \\| b\n| a |^'), 'a \\| b\n| a |\n|---|\n|  |')
  // The text below stays out of the table, and rows below are its own.
  assert.equal(await made('> | a |^\n> text'), '> | a |\n> |---|\n> |  |\n>\n> text')
  assert.equal(await made('| a |^\n| b |'), '| a |\n|---|\n| b |')
  const texts = ['> 1. | a |\n>    |---|\n>    |  |', 'text\n| a |\n|---|\n|  |\n\nend']
  for (const text of texts) assert.deepEqual(await cells(text), [['a'], ['']])
  for (const not of [
    'a | b^', '| a^', 'or | a |^', '||^ x', '|^', 'text^', '```\n| a |^\n```', '| a |^\n|---|', '| a | b |^\n|---|', '# | a |^',
    '| a |^\n---', 'text\n    | a |^',
  ]) {
    assert.equal(await made(not), not.replace('^', ''), not)
  }
})

test('cells that are pasted make a table', async () => {
  const text = tableFromCells([['Name', ' a|b '], ['x\ny'], ['', 'C:\\', '3']], '> ')
  assert.equal(text, '| Name | a\\|b |  |\n> |---|---|---|\n> | x<br>y |  |  |\n> |  | C:\\ | 3 |')
  assert.deepEqual(await cells(`> ${text}`), [['Name', 'a\\|b', ''], ['x<br>y', '', ''], ['', 'C:\\', '3']])
  assert.deepEqual([tableFromCells([]), tableFromCells([[]])], ['', ''])
})

// ── Any table ──

/** Always the same numbers, so that a failure comes again. */
function chance(seed) {
  let s = seed
  const next = (n) => {
    s = (s * 1103515245 + 12345) % 2 ** 31
    return (s % 65_521) % n
  }
  return { next, one: (list) => list[next(list.length)] }
}
const WORDS = [
  '', '', 'a', 'b c', 'x\\|y', '`p\\|q`', '- l', '1. n', '# h', '> q', '**b**', '表', '🙂', 'e\\\\', 'end\\', '<br>', '[l](u)',
  '---', '===', '~~~', '\\|', '+ x', '[ ] t', '[!NOTE]', '***', '1.', '2)', '#', '-', '+',
]
/** What stands before the header, and before the other lines. */
const BOXES = [['', ''], ['> ', '> '], ['>', '> '], ['- ', '  '], ['> - ', '>   '], ['12. ', '    '], ['  ', ' '], ['text\n', '']]

function anyTable({ next, one }) {
  const width = 1 + next(4)
  const [first, rest] = one(BOXES)
  const outer = next(3) > 0
  const row = (count, make) => {
    const pad = () => ' '.repeat(next(3))
    // At the end of its text a `\` would take the pipe.
    const body = Array.from({ length: count }, make).map((w) => pad() + w + (w.endsWith('\\') ? ' ' : '') + pad()).join('|')
    return outer || next(4) === 0 ? `|${body}|` : body.trim()
  }
  const lines = [row(width, () => one(WORDS)), row(width, () => one(['-', '---', ':--', ':-:', '-----:']))]
  for (let n = next(5); n > 0; n--) lines.push(row(Math.max(1, width - 1 + next(3)), () => one(WORDS)) + ' '.repeat(next(2)))
  return first + lines.map((l, i) => (i ? rest : '') + l).join('\n') + one(['', '\n', '\n\nafter\n'])
}

const moved = (list, from, to) => {
  const all = [...list]
  all.splice(to, 0, ...all.splice(from, 1))
  return all
}

/** An edit, with the cells it should give, and which of the old cells it may write anew (`mine`). */
function anyEdit(state, table, { next, one }) {
  const { align, width } = table
  const was = grid(table)
  const rows = was.length
  const [r, c, to, at] = [next(rows), next(width), next(width), next(width + 1)]
  const [body, toRow] = rows > 1 ? [1 + next(rows - 1), 1 + next(rows - 1)] : [0, 0]
  const [word, side] = [one(WORDS), one(['left', 'center', 'right'])]
  const empty = Array(width).fill('')
  const same = { cells: was, align, mine: () => false }
  const row = (/** @type {number} */ y) => y === body && y > 0
  const column = (_, x) => x === c
  return one([
    () => ({ ...same, name: `setCell ${r} ${c} ${word}`, changes: setCell(table, r, c, word), cells: was.with(r, was[r].with(c, word)),
      mine: (y, x) => y === r && x === c }),
    () => ({ ...same, name: `addRow ${body + 1}`, changes: addRow(state, table, body + 1), cells: was.toSpliced(body + 1, 0, empty) }),
    () => ({ ...same, name: `deleteRow ${body}`, changes: deleteRow(state, table, body),
      cells: body > 0 ? was.toSpliced(body, 1) : was, mine: row }),
    () => ({ ...same, name: `moveRow ${body} ${toRow}`, changes: moveRow(state, table, body, toRow), cells: moved(was, body, toRow),
      mine: row }),
    () => ({ ...same, name: `addColumn ${at}`, changes: addColumn(table, at),
      cells: was.map((x) => x.toSpliced(at, 0, '')), align: align.toSpliced(at, 0, null) }),
    () => (width === 1 ? { ...same, name: 'deleteColumn, the last', changes: deleteColumn(table, c) } : {
      name: `deleteColumn ${c}`, changes: deleteColumn(table, c), cells: was.map((x) => x.toSpliced(c, 1)),
      align: align.toSpliced(c, 1), mine: column }),
    () => ({ name: `moveColumn ${c} ${to}`, changes: moveColumn(table, c, to), cells: was.map((x) => moved(x, c, to)),
      align: moved(align, c, to), mine: column }),
    () => ({ ...same, name: `alignColumn ${c} ${side}`, changes: alignColumn(table, c, side), align: align.with(c, side) }),
    () => ({ ...same, name: 'lineUp', changes: lineUp(state, table) }),
  ])()
}

/** Checked against the parser itself, which has a node for each cell with a text. */
function sameAsParser(state, table) {
  const found = []
  syntaxTree(state).iterate({
    from: table.from,
    to: table.to,
    enter(n) {
      // The space after a `\` at the end is the cell's to the parser.
      if (n.name === 'TableCell') found.push([n.from, state.sliceDoc(n.from, n.to).trimEnd()])
    },
  })
  assert.deepEqual(table.rows.flatMap((r) => r.cells).filter((x) => x.text !== '').map((x) => [x.from, x.text]), found)
}

test('any edit of any table gives a table with the cells one expects, and leaves the rest as it is', async () => {
  const names = new Set()
  let count = 0
  for (let seed = 1; seed <= 8000; seed++) {
    const luck = chance(seed * 7919)
    const text = anyTable(luck)
    const { state, table } = await read(text)
    // Some of them are no table at all: a row that begins as a list does.
    if (table === null) continue
    sameAsParser(state, table)
    const { name, changes, cells: want, align, mine } = anyEdit(state, table, luck)
    count++
    names.add(name.split(/[ ,]/)[0])
    const result = state.update({ changes }).state.doc.toString()
    const now = await read(result)
    const said = `${seed}: ${name}\n${text}\n=>\n${result}`
    assert.ok(now.table, said)
    sameAsParser(now.state, now.table)
    assert.deepEqual(grid(now.table), want, said)
    assert.deepEqual(now.table.align.map((a) => a ?? 'left'), align.map((a) => a ?? 'left'), said)
    // No change comes near what is around the table, nor the text of a cell that was not asked for.
    // (With its last row goes the line's end.)
    const kept = [[0, table.from], [Math.min(table.to + 1, state.doc.length), state.doc.length]]
    table.rows.forEach((row, y) => row.cells.forEach((x, i) => {
      if (!mine(y, i)) kept.push([x.from, x.to])
    }))
    for (const { from, to, insert } of changes) {
      for (const [a, b] of kept) assert.ok(to <= a || from >= b, `${said}\n${from}-${to} is in ${a}-${b}`)
      // Each line that stays keeps its own end, which the editor knows by its place: a new line goes in after it.
      assert.ok(!insert.includes('\n') || from === state.doc.lineAt(from).from || from === state.doc.length, `a line's end: ${said}`)
      assert.notEqual(state.sliceDoc(from, to), insert, `a change that changes nothing: ${said}`)
    }
    if (name === 'lineUp') {
      assert.deepEqual(lineUp(now.state, now.table), [], `lined up twice: ${said}`)
      assert.equal(result.replace(/[\s|-]/g, ''), text.replace(/[\s|-]/g, ''), said)
    }
    // With both outer pipes a row or a column that is added or deleted is one piece, so the spaces of the others are left alone too.
    if (/^(?:add|delete)/.test(name) && [table.rule, ...table.rows].every((x) => x.open && x.close)) {
      for (const { from, to, insert } of changes) assert.ok(from === to || insert === '', said)
    }
  }
  assert.equal(names.size, 9)
  assert.ok(count > 2500, `${count} tables`)
})

test('the lines alone give the same table as the parser', async () => {
  let count = 0
  for (let seed = 1; seed <= 3000; seed++) {
    const text = anyTable(chance(seed * 104_729))
    const { state, table } = await read(text)
    if (table === null) continue
    count++
    assert.deepEqual(readLines(state, table.from, table.to), table, text)
  }
  assert.ok(count > 1000)
  const { state, table } = await read('| a |\n|---|\n| b |\n')
  assert.equal(readLines(state, table.rows[1].from, table.to), null)
})

test('a busy computer changes nothing: a text is read to its end, and a header still makes its table', async (t) => {
  const { now } = Date
  let late = 0
  t.after(() => { Date.now = now })
  // Each time the parser looks at the clock 25 ms went by: more than a new state gives it.
  Date.now = () => now() + (late += 25)
  const { state, table } = await read('Words\n\n| a | b |\n|---|---|\n| c | d |\n')
  assert.equal(table?.rows.length, 2)
  const text = 'Words\n\n| a | b |'
  assert.equal(syntaxTree(state).length, state.doc.length)
  assert.notDeepEqual(tableFromHeader(await stateOf(text), text.length), [])
})

test('a text that is typed at the place of any cell is that cell’s, with what comes around it', async () => {
  for (let seed = 1; seed <= 4000; seed++) {
    const luck = chance(seed * 15_485_863)
    const text = anyTable(luck)
    const { state, table } = await read(text)
    if (table === null) continue
    const [r, c] = [luck.next(table.rows.length), luck.next(table.width)]
    const typed = `${luck.one(WORDS)}${luck.one(['', ' ', '|', '\n', 'x'])}`
    const source = mended(typed).reduceRight((t, m) => t.slice(0, m.from) + m.insert + t.slice(m.to), typed)
    assert.deepEqual(mended(source), [], typed)
    const row = table.rows[r]
    const cell = row.cells[c]
    const [from, to] = cell ? [cell.from, cell.to] : [endOf(row), endOf(row)]
    const more = around(table, r, c, source)
    const changes = [{ from: row.from, insert: more.start }, { from, to, insert: more.before + source + more.after }]
    const result = state.update({ changes }).state.doc.toString()
    const now = await read(result)
    const said = `${seed}: ${JSON.stringify(typed)} at ${r},${c}\n${text}\n=>\n${result}`
    assert.ok(now.table, said)
    assert.deepEqual(grid(now.table), grid(table).map((x, y) => (y === r ? x.with(c, source.trim()) : x)), said)
  }
})

test('a cell is found again in a table that another program wrote anew', async () => {
  const was = '| Name | Work | Notes |\n|---|---|---|\n| Alpha | 1 | a |\n| Beta | 2 | b |\n| Beta | 2 | b |'
  const table = [
    // The same table; a row above; the last of two rows that are the same; its own text and another one in its row changed.
    [was, 1, 1, [1, 1]],
    [was.replace('| Alpha', '| New | 1 | x |\n| Alpha'), 1, 1, [2, 1]],
    [was.replace('| Alpha', '| New | 1 | x |\n| Alpha'), 3, 0, [4, 0]],
    [was.replace('Alpha | 1 | a', 'Alpha | 7 | z'), 1, 1, [1, 1]],
    // Rows in another order, a column before it, one that is gone, a header with another name, and the header itself.
    ['| Name | Work | Notes |\n|---|---|---|\n| Beta | 2 | b |\n| Alpha | 1 | a |', 1, 2, [2, 2]],
    ['| Id | Name | Work | Notes |\n|---|---|---|---|\n| 1 | Alpha | 1 | a |\n| 2 | Beta | 2 | b |', 1, 1, [1, 2]],
    ['| Name | Notes |\n|---|---|\n| Alpha | a |\n| Beta | b |', 1, 1, null],
    [was.replace('Work', 'Days'), 2, 1, [2, 1]],
    [was.replace('Name', 'Title'), 0, 0, [0, 0]],
    // Its row is gone: no other one is taken for it.
    [was.replace('| Alpha | 1 | a |\n', ''), 1, 1, null],
    // A new row above that begins like it, up to the cell; its row changed places with one that does; and one that is like it all through.
    [was.replace('| Alpha', '| Alpha | 1 | z |\n| Alpha'), 1, 1, [2, 1]],
    [was.replace('| Alpha | 1 | a |\n| Beta | 2 | b |', '| Beta | 2 | b |\n| Alpha | 1 | a |'), 1, 0, [2, 0]],
    [was.replace('| Alpha', '| Alpha | 1 | a |\n| Alpha'), 1, 1, null],
  ]
  const old = (await read(was)).table
  for (const [text, r, c, want] of table) {
    const at = cellAfter(old, r, c, (await read(text)).table)
    assert.deepEqual(at && [at.r, at.c], want, `${r},${c} in\n${text}`)
  }
})

/** One change of the rows, which are known by their numbers here. @param {{ id: number, cells: string[] }[]} rows */
const changed = (rows, kind, a, b, fresh) => {
  if (kind === 'in') return rows.toSpliced(a, 0, { id: -1, cells: fresh })
  if (kind === 'out') return rows.toSpliced(a, 1)
  if (kind === 'cell') return rows.with(a, { id: rows[a].id, cells: rows[a].cells.with(b, fresh[b]) })
  return rows.with(a, rows[b]).with(b, rows[a])
}
const said = (rows) => JSON.stringify(rows.map((row) => row.cells))
const written = (rows) => ['| a | b | c |', '|---|---|---|', ...rows.map((row) => `| ${row.cells.join(' | ')} |`)].join('\n')

test('a row is found again where it really is, however many begin like it; where nobody can tell it is not taken for another', async () => {
  const seen = { found: 0, gone: 0, open: 0 }
  for (let seed = 1; seed <= 3000; seed++) {
    const luck = chance(seed * 32_452_843)
    const any = () => [luck.one(['x', 'x', 'y', '']), luck.one(['1', '1', '2']), luck.one(['p', 'q', ''])]
    const rows = Array.from({ length: 1 + luck.next(6) }, (_, id) => ({ id, cells: any() }))
    const [n, c, fresh] = [rows.length, luck.next(3), any()]
    const r = luck.next(n)
    const kind = luck.one(['in', 'in', 'out', 'swap'])
    const [a, b] = [luck.next(kind === 'in' ? n + 1 : n), luck.next(n)]
    const now = changed(rows, kind, a, b, fresh)
    const text = `${written(rows)}\n=>\n${written(now)}`
    const [old, table] = [(await read(written(rows))).table, (await read(written(now))).table]
    const at = cellAfter(old, r + 1, c, table)
    // All that one such change may have made of the row, when it gives this very text.
    const may = new Set()
    if (said(rows) === said(now)) may.add(r)
    else {
      for (let i = 0; i <= n; i++) {
        for (let j = 0; j < (kind === 'swap' ? n : 1); j++) {
          if (kind !== 'in' && i === n) continue
          const one = changed(rows, kind, i, j, now[i]?.cells)
          if (said(one) === said(now)) may.add(one.findIndex((row) => row.id === r))
        }
      }
    }
    const [want] = may
    const words = `${seed}: ${kind}, row ${r + 1}, may be ${[...may].map((i) => i + 1)}, is ${at?.r}\n${text}`
    if (may.size === 1 && want >= 0) {
      const twins = kind === 'swap' && rows.filter((row) => said([row]) === said([rows[r]])).length > 1
      // Of rows that say the same any may have come to a place: then it is one of them, or none.
      if (!twins) assert.deepEqual(at, { r: want + 1, c }, words)
      else if (at !== null) assert.equal(said([now[at.r - 1]]), said([rows[r]]), words)
      seen.found++
    } else {
      assert.equal(at, null, words)
      seen[may.size === 1 ? 'gone' : 'open']++
    }
  }
  assert.ok(Math.min(...Object.values(seen)) > 50, JSON.stringify(seen))
})

test('after many changes at once a row that is as it was is never taken for one that says something else', async () => {
  for (let seed = 1; seed <= 3000; seed++) {
    const luck = chance(seed * 49_979_687)
    const any = () => [luck.one(['x', 'x', 'y', '']), luck.one(['1', '1', '2']), luck.one(['p', 'q', 'r', 's'])]
    const rows = Array.from({ length: 1 + luck.next(7) }, (_, id) => ({ id, cells: any() }))
    const r = luck.next(rows.length)
    // Of two that said the same, one of them left looks as if the other had been changed.
    if (rows.some((row) => row.id !== r && said([row]) === said([rows[r]]))) continue
    let now = rows
    for (let i = 2 + luck.next(4); i > 0 && now.length > 0; i--) {
      const kind = luck.one(['in', 'out', 'swap', 'cell'])
      const a = luck.next(kind === 'in' ? now.length + 1 : now.length)
      const next = changed(now, kind, a, luck.next(kind === 'cell' ? 3 : now.length), any())
      // The row itself stays, as it was.
      if (next.some((row) => row.id === r && said([row]) === said([rows[r]]))) now = next
    }
    const at = cellAfter((await read(written(rows))).table, r + 1, 0, (await read(written(now))).table)
    const same = now.flatMap((row, i) => (said([row]) === said([rows[r]]) ? [i + 1] : []))
    const text = `${seed}: row ${r + 1} is ${at?.r}\n${written(rows)}\n=>\n${written(now)}`
    if (at !== null) assert.ok(same.includes(at.r), text)
    else assert.ok(same.length > 1, text)
  }
})
