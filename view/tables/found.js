// Which tables are in the document, and what is drawn in place of their lines. A table has another height than its lines, so all of them
// are known at any time and not only those on the screen; after a change only what it touched is read again.

import * as sdk from '/sdk/1/editor.js'
import { propertiesEnd, readLine } from '../live/lines.js'
import { endOf, readLines, readTable, tableAt } from './edits.js'
import { Drawn } from './drawn.js'

const { Annotation, EditorState, StateField, Transaction } = sdk.state
const { Decoration, EditorView } = sdk.view
const { ensureSyntaxTree, syntaxTree } = sdk.language

/** @typedef {import('../live/lines.js').State} State */
/** @typedef {import('../live/lines.js').Node} Node */
/** @typedef {import('./edits.js').Table} Table */
/** @typedef {import('./edits.js').Cell} Cell */
/**
 * What is around a table that is in a quote, a list or a callout: the place of its edge in pixels, and what its first line has there.
 * @typedef {object} Frame
 * @property {number} indent
 * @property {number[]} bars
 * @property {{ text: string, dot: boolean, at: number }[]} marks of a list
 * @property {{ kind: string, first: boolean, last: boolean, at: number } | null} callout
 */
/**
 * A table that is drawn, from the start of its first line to the end of its last.
 * @typedef {object} Found
 * @property {number} from
 * @property {number} to
 * @property {number} head where its header begins
 * @property {Node | null} node null when the parser has not come to it again since a change
 * @property {Drawn} widget
 * @property {Table | null} [table] read when it is asked for
 */
/**
 * @typedef {object} Tables
 * @property {import('/sdk/1/editor.js').common.Tree} tree
 * @property {readonly Found[]} list in the order of the text
 * @property {number} writing where a table begins that somebody writes as text: it stays so until they leave it. -1 without one
 * @property {import('/sdk/1/editor.js').view.DecorationSet} drawn
 */

/** This change was made in a cell, whose text is now from `from` to `to`. */
/** @type {import('/sdk/1/editor.js').state.AnnotationType<{ from: number, to: number }>} */
export const fromCell = Annotation.define()

/** Cells can be typed in. @param {State} state */
export const canType = (state) => !state.readOnly && state.facet(EditorView.editable)

/** Blocks that may have a table in them. */
const HOLDS = new Set(['Document', 'Blockquote', 'BulletList', 'OrderedList', 'ListItem'])

/** @param {State} state @returns {Node[]} */
function nodesOf(state) {
  const top = propertiesEnd(state)
  /** @type {Node[]} */
  const out = []
  syntaxTree(state).iterate({
    enter(n) {
      if (n.name === 'Table' && n.from >= top) out.push(n.node)
      return HOLDS.has(n.name)
    },
  })
  return out
}

/** @param {State} state @param {number} from @param {number} to @returns {Frame | null} */
function frameOf(state, from, to) {
  const [first, last] = [readLine(state, state.doc.lineAt(from)), readLine(state, state.doc.lineAt(to))]
  if (first.indent === 0) return null
  const { callout } = first
  return {
    indent: first.indent,
    bars: first.bars,
    marks: first.marks.filter((m) => m.kind === 'item' || m.kind === 'number')
      .map((m) => ({ text: state.sliceDoc(m.from, m.to).trim(), dot: m.kind === 'item', at: m.at })),
    callout: callout && { ...callout, last: last.callout?.last ?? false },
  }
}

/** @param {State} state @param {Found} found @returns {Table | null} */
const readFound = (state, found) => (found.node === null ? readLines(state, found.head, found.to) : readTable(state, found.node))

/** The rows of a table that is drawn. @param {State} state @param {Found} found @returns {Table} */
export function tableOf(state, found) {
  // It was read when it was found, so it can be read.
  return found.table ??= /** @type {Table} */ (readFound(state, found))
}

/**
 * @param {State} state @param {Tables | null} was @param {import('/sdk/1/editor.js').state.Transaction | null} tr
 * @returns {Tables}
 */
function build(state, was, tr) {
  const { doc } = state
  const tree = syntaxTree(state)
  const fixed = !canType(state)
  const { main } = state.selection
  /** Those of before, by where they are now. @type {Map<number, Found & { touched: boolean }>} */
  const known = new Map()
  for (const f of was?.list ?? []) {
    const touched = tr !== null && tr.docChanged && tr.changes.touchesRange(f.from, f.to) !== false
    const [from, to] = tr === null ? [f.from, f.to] : [tr.changes.mapPos(f.from, 1), tr.changes.mapPos(f.to, -1)]
    const head = tr === null ? f.head : tr.changes.mapPos(f.head, 1)
    if (from < to) known.set(from, { ...f, from, to, head, table: null, touched })
  }
  /** @type {Found[]} */
  const list = []
  const writing = was === null || was.writing < 0 ? -1 : tr?.changes.mapPos(was.writing, -1) ?? was.writing
  // Somebody types a table as text: it is not drawn under their hands, but when they go on below it.
  const typed = tr !== null && tr.docChanged && tr.isUserEvent('input') && !tr.isUserEvent('input.paste') && !tr.annotation(fromCell)
  const near = (/** @type {number} */ from, /** @type {number} */ to) =>
    main.head >= from && main.head <= doc.lineAt(Math.min(to + 1, doc.length)).to
  let stays = -1

  /** @param {number} from @param {number} to @param {number} head @param {Node | null} node */
  const add = (from, to, head, node) => {
    const old = known.get(from)
    if (near(from, to) && (writing === from || (typed && old === undefined && main.empty))) {
      stays = from
      return
    }
    /** @type {Found} */
    const found = { from, to, head, node, widget: /** @type {any} */ (null) }
    const nested = node === null ? old?.widget.frame !== null : node.parent?.name !== 'Document'
    if (old !== undefined && !old.touched && !nested && old.to === to && old.widget.fixed === fixed) found.widget = old.widget
    else {
      const table = readFound(state, found)
      if (table === null) return
      const frame = !nested ? null : node === null ? old?.widget.frame ?? null : frameOf(state, from, to)
      const widget = new Drawn(table, frame, fixed)
      Object.assign(found, { table, widget: old?.widget.eq(widget) ? old.widget : widget })
    }
    list.push(found)
  }

  const nodes = nodesOf(state)
  // So far the parser has come. What is there, or ends there, is as it was until then, but for its lines.
  const end = tree.length < doc.length ? tree.length : Infinity
  const late = [...known.values()].filter((f) => f.to >= end)
  const from = late[0]?.from ?? Infinity
  for (const node of nodes) {
    const [a, b] = [doc.lineAt(node.from).from, doc.lineAt(node.to).to]
    if (b < from && b < end) add(a, b, node.from, node)
  }
  for (const f of late) {
    let { to } = f
    while (to < doc.length) {
      const next = doc.lineAt(to + 1)
      if (!/^[\s>]*\|/.test(next.text)) break
      to = next.to
    }
    if (to > (list.at(-1)?.to ?? -1)) add(f.from, to, f.head, null)
  }
  const drawn = Decoration.set(list.map((f) => Decoration.replace({ widget: f.widget, block: true }).range(f.from, f.to)))
  return { tree, list, writing: stays, drawn }
}

/** @type {import('/sdk/1/editor.js').state.StateField<Tables>} */
export const tables = StateField.define({
  create: (state) => build(state, null, null),
  update(was, tr) {
    const { startState, state } = tr
    const other = tr.docChanged || syntaxTree(state) !== was.tree || (was.writing >= 0 && tr.selection !== undefined)
      || canType(startState) !== canType(state)
    return other ? build(state, was, tr) : was
  },
  provide: (f) => [
    EditorView.decorations.from(f, (t) => t.drawn),
    // The caret of the text is never in a table's lines: they are not on the page.
    EditorView.atomicRanges.of((view) => view.state.field(f).drawn),
    // What is selected in a cell is shown there, and not by a colour over all of the table.
    EditorView.editorAttributes.compute(['selection', f], (state) => {
      const { from, to } = state.selection.main
      const found = foundAt(state, from)
      return found !== null && to <= found.to && !(from === found.from && to === found.to) ? { class: 'md-in-table' } : {}
    }),
  ],
})

/** The drawn table that has `pos` in its lines. @param {State} state @param {number} pos @returns {Found | null} */
export function foundAt(state, pos) {
  const list = state.field(tables, false)?.list ?? []
  let [a, z] = [0, list.length]
  while (a < z) {
    const m = (a + z) >> 1
    if (/** @type {Found} */ (list[m]).to < pos) a = m + 1
    else z = m
  }
  const found = list[a]
  return found !== undefined && found.from <= pos ? found : null
}

/**
 * A cell of a drawn table. `cell` is undefined when its row is too short to have it.
 * @typedef {{ found: Found, table: Table, r: number, c: number, cell: Cell | undefined }} Place
 */
/**
 * The cell at `pos`, or the nearest one when `pos` is beside the cells.
 * @param {State} state @param {number} pos @returns {Place | null}
 */
export function placeAt(state, pos) {
  const found = foundAt(state, pos)
  if (found === null) return null
  const table = tableOf(state, found)
  const r = Math.max(0, table.rows.findLastIndex((row) => row.start <= pos))
  const cells = table.rows[r]?.cells ?? []
  const at = cells.findIndex((x) => pos <= x.end)
  const c = Math.max(0, Math.min(at < 0 ? cells.length - 1 : at, table.width - 1))
  return { found, table, r, c, cell: cells[c] }
}

/**
 * The cell that the selection is in; null when it is in none, or in several.
 * @param {State} state @returns {Place | null}
 */
export function chosen(state) {
  const { ranges, main } = state.selection
  if (ranges.length > 1) return null
  const place = placeAt(state, main.head)
  if (place === null || main.empty) return place
  return place.cell !== undefined && main.from >= place.cell.start && main.to <= place.cell.end ? place : null
}

/**
 * What is to be selected in place of a selection that nobody would see: of one in a table that is no cell's, the part in the cell where it
 * began; of one that goes over a table's edge, with all of the table. Null when it is seen as it is.
 * @param {State} state @returns {{ anchor: number, head: number } | null}
 */
export function heldIn(state) {
  const { main, ranges } = state.selection
  /** @param {number} pos the table that has it inside, and not at its edge */
  const inside = (pos) => {
    const found = foundAt(state, pos)
    return found !== null && pos > found.from && pos < found.to ? found : null
  }
  // One caret at a time can be in a cell.
  if (ranges.length > 1) return ranges.some((r) => inside(r.from) ?? inside(r.to)) ? { anchor: main.anchor, head: main.head } : null
  if (main.empty || chosen(state) !== null) return null
  const [first, last] = [foundAt(state, main.from), foundAt(state, main.to)]
  if (first === null || first !== last) {
    const from = inside(main.from)?.from ?? main.from
    const to = inside(main.to)?.to ?? main.to
    if (from === main.from && to === main.to) return null
    return main.anchor < main.head ? { anchor: from, head: to } : { anchor: to, head: from }
  }
  if (main.from === first.from && main.to === first.to) return null
  const { rows, rule } = tableOf(state, first)
  const { anchor, head } = main
  if (anchor >= rule.start && anchor <= rule.to) {
    // The line of dashes is seen as the head of its columns.
    const c = Math.max(0, rule.cells.findIndex((x) => anchor <= x.end))
    const at = rows[0]?.cells[c]?.to ?? first.from
    return { anchor: at, head: at }
  }
  const place = placeAt(state, anchor)
  const row = rows[place?.r ?? 0]
  const cell = place?.cell ?? (row && { from: endOf(row), to: endOf(row) })
  if (cell === undefined) return null
  const near = (/** @type {number} */ pos) => Math.max(cell.from, Math.min(pos, cell.to))
  return { anchor: near(anchor), head: near(head) }
}

/** How long a deletion beside a table may wait for the parser, in milliseconds. */
const PARSE_MS = 200

/**
 * A deletion by the person leaves a table as it is, whatever key or command makes it: the line breaks at its two ends stay, and the empty
 * line that keeps the text below from becoming a row of it, or the one above from taking it apart. Where nothing else is deleted the caret
 * goes into the table, or stays when it was on its way from it. All of a table can be deleted, with what is around it.
 */
export const kept = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent('delete') || tr.isUserEvent('delete.table') || tr.annotation(fromCell)) return tr
  const { startState: state } = tr
  const { doc } = state
  /** @type {{ from: number, to: number, insert: string }[]} */
  let changes = []
  tr.changes.iterChanges((from, to, _a, _b, text) => changes.push({ from, to, insert: text.sliceString(0) }))
  // Only a line break that goes brings lines together.
  if (!changes.some((c) => doc.sliceString(c.from, c.to).includes('\n'))) return tr
  const { list } = state.field(tables)
  /** @type {Found[]} */
  const held = []
  /** @type {import('/sdk/1/editor.js').state.Transaction | null} */
  let then = null
  for (const f of list) {
    const [above, below] = [f.from > 0 ? doc.lineAt(f.from - 1) : null, f.to < doc.length ? doc.lineAt(f.to + 1) : null]
    const all = changes.some((c) => c.from <= f.from && c.to >= f.to)
    // And only near the table does it matter to it.
    const near = changes.some((c) => c.to >= (above?.from ?? 0) - 1 && c.from <= (below?.to ?? doc.length))
    if (all || !near) continue
    const edge = changes.some((c) => (c.from <= f.to && c.to > f.to) || (c.from < f.from && c.to >= f.from))
    if (!edge) {
      then ??= state.update({ changes: tr.changes, filter: false })
      const [from, to] = [tr.changes.mapPos(f.from, 1), tr.changes.mapPos(f.to, -1)]
      const was = tableOf(state, f)
      const read = ensureSyntaxTree(then.state, Math.min(then.state.doc.length, then.state.doc.lineAt(to).to + 1), PARSE_MS)
      const now = read && tableAt(then.state, from)
      if (now && now.rows.length === was.rows.length && now.width === was.width && then.state.doc.lineAt(now.to).to === to) continue
    }
    held.push(f)
    const blank = (/** @type {typeof above} */ line) => line !== null && !/[^\s>]/.test(line.text)
    const [low, high] = [blank(above) ? (above?.from ?? 0) - 1 : f.from - 1, blank(below) ? (below?.to ?? 0) + 1 : f.to + 1]
    changes = changes.flatMap((c) => {
      if (c.to <= low || c.from >= high) return [c]
      // What is on the two sides of the table goes, and what keeps them from it stays.
      const parts = [{ ...c, to: Math.min(c.to, low) }, { ...c, from: Math.max(c.from, high) }]
      return parts.filter((p) => p.to > p.from).map((p) => (p.to === c.to || p.from === c.from ? p : { ...p, insert: '' }))
    })
  }
  if (held.length === 0) return tr
  const userEvent = tr.annotation(Transaction.userEvent)
  if (changes.length > 0) return { changes, scrollIntoView: true, ...(userEvent ? { userEvent } : {}) }
  const { main } = state.selection
  const back = held.find((f) => f.to < main.head && tr.changes.touchesRange(f.to, main.head) !== false && !tr.isUserEvent('delete.forward'))
  const on = held.find((f) => f.from > main.head && !tr.isUserEvent('delete.backward'))
  if (!main.empty || tr.isUserEvent('delete.line') || (back ?? on) === undefined) return []
  const { rows } = tableOf(state, back ?? /** @type {Found} */ (on))
  const anchor = back === undefined ? rows[0]?.cells[0]?.from : rows.at(-1)?.cells.at(-1)?.to
  return { selection: { anchor: anchor ?? main.head }, scrollIntoView: true }
})

/**
 * Text that is written on the empty line right below a table would be a row of it: an empty line comes between. Who begins with a pipe
 * means a row.
 */
export const apart = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent('input') || tr.annotation(fromCell)) return tr
  const { startState: state } = tr
  let at = -1
  let insert = ''
  tr.changes.iterChanges((from, to, start, _, text) => {
    const line = state.doc.lineAt(from)
    if (at >= 0 || line.from === 0 || to > line.to || /[^\s>]/.test(line.text) || !/^[^\n|]*[^\s>|]/.test(text.sliceString(0))) return
    if (foundAt(state, line.from - 1) === null || foundAt(state, line.from) !== null) return
    at = start - (from - line.from)
    insert = `${line.text.trimEnd()}\n`
  })
  return at < 0 ? tr : [tr, { changes: { from: at, insert }, sequential: true }]
})
