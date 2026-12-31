// Which tables are in a document, looked at again only near a change: whatever is typed, it is what one finds who looks at all of it.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as sdk from '/sdk/1/editor.js'
import { stateOf } from '../testkit/node.mjs'
import { build, kept, partOf, tableOf, tables } from '../view/tables/found.js'

const { EditorSelection } = sdk.state
const { syntaxTree } = sdk.language

/** Numbers that look random and are the same each time. */
function chance(seed) {
  let x = seed
  const next = (most) => {
    x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0
    return (x >>> 8) % most
  }
  return { next, one: (all) => all[next(all.length)] }
}
const T = '| a | b |\n|---|---|\n| c | d |\n'
const PIECES = [T, `\n${T}\n`, `> ${T.trim().replaceAll('\n', '\n> ')}\n\n`, `- item\n\n  ${T.trim().replaceAll('\n', '\n  ')}\n\n`, 'words\n', 'words\n\n', '# head\n',
  '```\n', '\n', '\n\n', 'a | b\n--|--\nc\n\n', '---\n', '    code\n', '<div>\n', '|', ' ', '- ', '> ', '<!--\n', '-->\n', '  ', '[a]: b\n', 'x', '===\n', '1. one\n']

/** All that one can tell of them. */
function said(state, { list, drawn }) {
  const all = []
  for (let at = drawn.iter(); at.value !== null; at.next()) all.push([at.from, at.to, at.value.spec.widget === list[all.length]?.widget])
  return {
    list: list.map((f) => ({
      from: f.from, to: f.to, head: f.head, nested: f.nested, parsed: f.parsed, frame: f.widget.frame, rows: tableOf(state, { ...f, table: null })?.rows.map((r) => r.cells),
    })),
    drawn: all,
  }
}

test('what is looked at again near a change is all that changed', async () => {
  let some = 0
  for (let seed = 1; seed <= 400; seed++) {
    const luck = chance(seed * 7919)
    let state = await stateOf(Array.from({ length: 12 + luck.next(12) }, () => luck.one(PIECES)).join(''), [tables])
    for (let n = 0; n < 12; n++) {
      const change = () => {
        const from = luck.next(state.doc.length + 1)
        return { from, to: Math.min(state.doc.length, from + (luck.next(3) > 0 ? 0 : luck.next(12))), insert: luck.next(4) > 0 ? luck.one(PIECES) : '' }
      }
      const first = change()
      const second = change()
      const tr = state.update({ changes: second.from > first.to && luck.next(4) === 0 ? [first, second] : first })
      const was = state.field(tables)
      const part = partOf(was, tr)
      if (part !== null && (part.from > 0 || part.to < Infinity)) some++
      state = tr.state
      const now = state.field(tables)
      const about = `${seed} ${n}\n${tr.startState.doc}\n=>\n${state.doc}\n${JSON.stringify(part)}`
      assert.deepEqual(said(state, now), said(state, build(state, was, tr, null)), about)
      assert.ok(now.drawn.size === now.list.length && said(state, now).drawn.every(([, , same]) => same), about)
      assert.deepEqual(said(state, now).list, said(state, (await stateOf(state.doc.toString(), [tables])).field(tables)).list, about)
    }
  }
  assert.ok(some > 2500, `${some}`)
})

test('so it is while the parser has not come to the end', async () => {
  const part = `Words\n\n${T}\n- item\n\n  ${T.trim().replaceAll('\n', '\n  ')}\n\n`
  const empty = await stateOf('', [tables])
  const luck = chance(7919)
  let some = 0
  for (let run = 0; run < 4; run++) {
    let { state } = empty.update({ changes: { from: 0, insert: part.repeat(5000) } })
    for (let n = 0; n < 40 && syntaxTree(state).length < state.doc.length; n++) {
      const end = syntaxTree(state).length
      const { length } = state.doc
      const from = Math.min(length, Math.max(0, [luck.next(end), end - luck.next(200), end + luck.next(200), luck.next(500)][(run + n) % 4]))
      const tr = state.update({ changes: { from, to: Math.min(length, from + luck.next(9)), insert: luck.one(PIECES) } })
      const was = state.field(tables)
      const looked = partOf(was, tr)
      if (looked !== null && looked.to < Infinity) some++
      state = tr.state
      assert.deepEqual(said(state, state.field(tables)), said(state, build(state, was, tr, null)), `${run} ${n} ${from} ${JSON.stringify(looked)}`)
    }
  }
  assert.ok(some > 0, `${some}`)
})

test('a key in a paragraph looks at its neighbours, however many tables there are', async () => {
  const part = `Words\n\n${T}\n`
  let state = await stateOf(part.repeat(5000), [tables])
  const at = part.length * 2500 + 5
  const was = state.field(tables)
  const tr = state.update({ changes: { from: at, insert: 'x' } })
  const { from, to } = partOf(was, tr)
  assert.ok(to - from < 5 * part.length, `${from} ${to}`)
  const times = []
  for (let n = 0; n < 40; n++) {
    const next = state.update({ changes: { from: at, insert: 'x' } })
    void next.state.field(tables)
    const start = performance.now()
    void build(next.state, state.field(tables), next, partOf(state.field(tables), next))
    times.push(performance.now() - start)
    state = next.state
  }
  assert.ok(Math.min(...times) < 4, `${Math.min(...times)}`)
})

/** What the find bar does with all hits, or with the first one from `from` on. */
async function replaced(text, what, by, from = -1) {
  const state = await stateOf(text, [tables, kept])
  const hits = [...text.matchAll(new RegExp(what, 'g'))].map((m) => ({ from: m.index, to: m.index + m[0].length }))
  const first = hits.findIndex((h) => h.from >= from)
  const [some, next] = from < 0 ? [hits, undefined] : [[hits[first]], hits[first + 1]]
  const changes = state.changes(some.map((h) => ({ ...h, insert: by })))
  const tr = state.update({
    changes, userEvent: from < 0 ? 'input.replace.all' : 'input.replace',
    ...(next ? { selection: EditorSelection.single(next.from, next.to).map(changes) } : {}),
  })
  return { text: tr.newDoc.toString(), next: tr.state.sliceDoc(tr.state.selection.main.from, tr.state.selection.main.to), at: tr.state.selection.main.from }
}

test('what the find bar replaces in a cell is written as a cell has it', async () => {
  assert.equal((await replaced('| read and write | done |\n|---|---|\n| and | x |\n', 'and', '|')).text, '| read \\| write | done |\n|---|---|\n| \\| | x |\n')
  assert.equal((await replaced('and | b\n---|---\nand | d\n', 'and', '')).text, '|  | b\n---|---\n|  | d\n')
  assert.equal((await replaced(`${T}\nc | d\n`, 'c', 'x\ny')).text, '| a | b |\n|---|---|\n| x<br>y | d |\n\nx\ny | d\n')
  // Over cells, on the dashes, over an edge: as it was. All of a table goes.
  assert.equal((await replaced(`${T}\nc | d\n`, 'c \\| d', 'x')).text, `${T}\nx\n`)
  assert.equal((await replaced(`${T}\n--\n`, '--', '+')).text, `${T}\n+\n`)
  assert.equal((await replaced(`${T}\nwords\n`, 'd \\|\\n\\nwo', 'x')).text, `${T}\nwords\n`)
  assert.equal((await replaced(`One\n\n${T}\nwords\n`, '\\|[^]*\\|\\n', 'x\n')).text, 'One\n\nx\n\nwords\n')
  // Step by step the bar goes on to the next hit, also from one that stays.
  const text = 'and\n\n| and | and |\n|---|---|\n| c | and |\n\nand\n'
  assert.deepEqual(await replaced(text, 'and', '|', 0), { text: text.replace('and', '|'), next: 'and', at: 5 })
  assert.deepEqual(await replaced(text, 'and', '|', 6), { text: text.replace('| and | and', '| \\| | and'), next: 'and', at: 12 })
  assert.deepEqual(await replaced(`${T}\n--\n`, '--', '+', 0), { text: `${T}\n--\n`, next: '--', at: 15 })
})

test('whatever is replaced, each table keeps its shape', async () => {
  const TEXTS = [`One\n\n${T}\ntwo\n\n${T}\nc\n`, 'a | b\n--|--\nc | d\n\na\n', `> ${T.trim().replaceAll('\n', '\n> ')}\n>\n> a\n`, `# a\n\n${T}\n- a\n- c\n`]
  for (const text of TEXTS) {
    const shape = async (t) => {
      const state = await stateOf(t, [tables])
      return state.field(tables).list.map((f) => tableOf(state, f)).map((t2) => [t2.width, t2.rows.length])
    }
    for (const what of ['a', '[ac]', '\\n\\n', '\\w', ' ', '\\n', '\\|', '[^\\n]+', '-+']) {
      for (const by of ['', '|', '-', '#', '\n', 'x', '\\', '- ', '| x |', '\n\n', '`']) {
        const now = (await replaced(text, what, by)).text
        const [was, is] = [await shape(text), await shape(now)]
        // More may come: text that becomes a table is one.
        for (const one of was) assert.ok(is.some((s) => s.join() === one.join()), JSON.stringify([text, what, by, now]))
      }
    }
  }
})

test('many tables are all parted from the text by one change', async () => {
  for (const count of [10, 1500]) {
    const text = `${`Words\n\n${T}\n`.repeat(count)}End\n`
    const start = performance.now()
    const now = (await replaced(text, '\\n\\n', '\n')).text
    if (count > 10) assert.ok(performance.now() - start < 20_000)
    const state = await stateOf(now, [tables])
    const all = state.field(tables).list.map((f) => tableOf(state, f))
    assert.equal(all.length, count)
    assert.ok(all.every((t) => t.width === 2 && t.rows.length === 2))
  }
})
