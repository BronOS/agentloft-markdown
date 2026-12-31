// Where a picture goes that is saved only now, when another program wrote to the file meanwhile. Its place goes along with the text; and
// when what stood there is gone, it is a place near by where it does no harm: never in the middle of a word, in code, in an address or in
// a cell that is another one's.

import * as sdk from '/sdk/1/editor.js'
import { RAW } from './live/blocks.js'
import { propertiesEnd } from './live/lines.js'
import { cellAfter, tableAt, tablesIn } from './tables/edits.js'

const { syntaxTree } = sdk.language

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./live/lines.js').Node} Node */
/** @typedef {import('./tables/edits.js').Table} Table */
/** @typedef {import('/sdk/1/editor.js').state.ChangeDesc} ChangeDesc */
/** A place, or what is selected. `c`: the column of a cell that its row does not have yet; then the place is where the row begins. */
/** @typedef {{ from: number, to: number, c?: number }} Spot */

/** What a picture or a table would cut in two, as the person is told. @type {Record<string, string>} */
const WHOLE = {
  InlineCode: 'code', URL: 'an address', Autolink: 'an address', LinkReference: 'an address', LinkTitle: 'an address', Image: 'a picture',
  HTMLTag: 'a tag', Comment: 'a comment', ProcessingInstruction: 'a tag',
}

/**
 * What is around either end of a place where nothing but text can be, and what it is called.
 * @param {State} state @param {number} from @param {number} to @returns {{ name: string, node: Node } | null}
 */
function wholeAt(state, from, to) {
  for (const pos of [from, to]) {
    let n = /** @type {Node | null} */ (syntaxTree(state).resolveInner(pos, -1))
    for (; n !== null; n = n.parent) {
      if (pos <= n.from || (from <= n.from && to >= n.to)) continue
      if (RAW.has(n.name) && n.name !== 'Table') return { name: 'code', node: n }
      if (pos >= n.to) continue
      const name = WHOLE[n.name]
      if (name !== undefined) return { name, node: n }
      // From the end of a link's words on it is its address.
      const close = n.name === 'Link' ? n.getChildren('LinkMark')[1] : undefined
      if (close !== undefined && pos > close.from) return { name: 'an address', node: n }
    }
  }
  return null
}

/**
 * What stands around either end of a place where nothing but text can be: code, an address, the properties at the top. Null when there is
 * none; what is selected as a whole goes away and is none.
 * @param {State} state @param {number} from @param {number} [to]
 */
export const textAt = (state, from, to = from) => (from < propertiesEnd(state) ? 'the properties' : wholeAt(state, from, to)?.name ?? null)

/**
 * The nearest place where a block can stand: beside what would be cut in two, below a table and below code. `apart`: with an empty line
 * between them.
 * @param {State} state @param {number} pos @param {boolean} cell it is meant for the table that is there
 * @param {(pos: number) => boolean} fits whether one that is put there, apart, is none of the code around it
 * @returns {{ pos: number, apart: boolean }}
 */
export function freeAt(state, pos, cell, fits) {
  const top = propertiesEnd(state)
  if (pos < top) return { pos: top, apart: true }
  const table = cell ? null : tableAt(state, pos)
  if (table !== null) return { pos: table.to, apart: true }
  const around = wholeAt(state, pos, pos)
  if (around === null) return { pos, apart: false }
  const { node: { name, from, to } } = around
  if (RAW.has(name)) return { pos: fits(to) ? to : from, apart: true }
  return freeAt(state, to, cell, fits)
}

const LETTER = /[\p{L}\p{N}]/u

/**
 * A place in some words that were written anew: at their end or their start when it was there, and never in the middle of a word, unless it
 * was between these letters before.
 * @param {string} old @param {number} at @param {string} now @param {number} mapped where it is by the changes alone
 * @param {boolean} other hardly a letter of the words is left
 */
function inWords(old, at, now, mapped, other) {
  const { length } = now
  if (mapped <= 0 || mapped >= length) return Math.max(0, Math.min(mapped, length))
  if (other) return mapped * 2 < length ? 0 : length
  if (at >= old.length) return length
  if (at <= 0) return 0
  const [before, after] = [now[mapped - 1] ?? '', now[mapped] ?? '']
  if ((old[at - 1] === before && old[at] === after) || !LETTER.test(before) || !LETTER.test(after)) return mapped
  let [a, z] = [mapped, mapped]
  while (a > 0 && LETTER.test(now[a - 1] ?? '')) a--
  while (z < length && LETTER.test(now[z] ?? '')) z++
  return mapped - a < z - mapped ? a : z
}

/** More than half of the letters from `from` to `to` are gone. @param {ChangeDesc} changes @param {number} from @param {number} to */
function isOther(changes, from, to) {
  let gone = 0
  changes.iterChangedRanges((a, b) => { gone += Math.max(0, Math.min(b, to) - Math.max(a, from)) }, true)
  return gone * 2 > to - from
}

/** The row and the column of a place in a table. @param {Table} table @param {number} pos @returns {{ r: number, c: number }} */
function seatOf({ rows, width }, pos) {
  const r = Math.max(0, rows.findLastIndex((row) => row.start <= pos))
  const cells = rows[r]?.cells ?? []
  const c = cells.findIndex((x) => pos <= x.end)
  return { r, c: Math.max(0, Math.min(c < 0 ? cells.length - 1 : c, width - 1)) }
}

/**
 * The place after a change of another program's.
 * @param {State} was @param {State} state both read by the parser as far as the place @param {ChangeDesc} changes
 * @param {Spot} spot @param {Spot} mapped where it is by the changes alone @param {boolean} cell it is in a cell
 * @returns {{ spot: Spot, cell: boolean }} not in a cell any more when that is gone
 */
export function spotAfter(was, state, changes, spot, mapped, cell) {
  const table = cell ? tableAt(was, spot.from) : null
  if (table !== null) {
    if (changes.touchesRange(table.from, table.to) === false) return { spot: mapped, cell }
    const now = inCell(was, state, changes, spot, mapped, table)
    if (now !== null) return { spot: now, cell }
  }
  const same = spot.from < spot.to && was.sliceDoc(spot.from, spot.to) === state.sliceDoc(mapped.from, mapped.to)
  const line = was.doc.lineAt(spot.to)
  if (table === null && (same || changes.touchesRange(line.from, line.to) === false)) return { spot: mapped, cell: false }
  const to = state.doc.lineAt(mapped.to)
  const other = table !== null || isOther(changes, line.from, line.to)
  const pos = to.from + inWords(line.text, spot.to - line.from, to.text, mapped.to - to.from, other)
  return { spot: { from: pos, to: pos }, cell: false }
}

/** @param {State} was @param {State} state @param {ChangeDesc} changes @param {Spot} spot @param {Spot} mapped @param {Table} table */
function inCell(was, state, changes, spot, mapped, table) {
  const at = seatOf(table, spot.from)
  const c = spot.c ?? at.c
  const cell = table.rows[at.r]?.cells[c]
  const touched = cell === undefined || changes.touchesRange(cell.from, cell.to) !== false
  for (const now of tablesIn(state, changes.mapPos(table.from, -1), changes.mapPos(table.to, 1))) {
    const here = mapped.from >= now.from && mapped.from <= now.to ? seatOf(now, mapped.from) : null
    const to = cellAfter(table, at.r, c, now, here, touched)
    const row = to && now.rows[to.r]
    if (!row) continue
    const one = row.cells[to.c]
    if (one === undefined) return { from: row.from, to: row.from, c: to.c }
    if (cell === undefined) return { from: one.to, to: one.to }
    const inOld = (/** @type {number} */ pos) => Math.max(0, Math.min(pos - cell.from, cell.text.length))
    const [x, y] = [inOld(spot.from), inOld(spot.to)]
    if (cell.text === one.text) return { from: one.from + x, to: one.from + y }
    const inside = mapped.from >= one.from && mapped.to <= one.to
    const same = x < y && was.sliceDoc(spot.from, spot.to) === state.sliceDoc(mapped.from, mapped.to)
    if (inside && same) return { from: mapped.from, to: mapped.to }
    const other = isOther(changes, cell.from, cell.to)
    const pos = one.from + (inside ? inWords(cell.text, y, one.text, mapped.to - one.from, other) : one.text.length)
    return { from: pos, to: pos }
  }
  return null
}
