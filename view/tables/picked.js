// What one selects with the mouse in a table that nobody types in: in Reading, and in a file that is only read. Its cells are plain
// elements there, and the browser selects in them. The document's selection follows, and from it agentloft knows what a note is to be on.

import * as sdk from '/sdk/1/editor.js'
import { gridOf, parts, tdOf } from './drawn.js'
import { canType, foundAt, placeAt, tableOf } from './found.js'

const { Annotation } = sdk.state
const { ViewPlugin } = sdk.view

/** @typedef {import('../live/lines.js').View} View */
/** @typedef {import('./edits.js').Cell} Cell */
/** @typedef {import('./drawn.js').Part} Part */
/** One end of what is selected. `edge`: on that side its cell shows no more. @typedef {{ pos: number, cell?: Cell, edge?: boolean }} End */

/** What the browser selects: where it began and where it goes to. `up`: back towards the top. */
/** @typedef {{ ends: [Node, number, Node, number], up: boolean }} Shown */

/** The browser shows this selection already. */
export const byHand = Annotation.define()

/** The pieces of a cell's text on the page. @param {Element} td */
function textsOf(td) {
  /** @type {{ node: Text, part: Part }[]} */
  const out = []
  const walk = document.createTreeWalker(td, NodeFilter.SHOW_TEXT)
  for (let t = walk.nextNode(); t !== null; t = walk.nextNode()) {
    const part = parts.get(t)
    if (part !== undefined) out.push({ node: /** @type {Text} */ (t), part })
  }
  return out
}

/** @param {Node} node @param {string} what @returns {Element | null} */
const around = (node, what) => (node instanceof Element ? node : node.parentElement)?.closest(what) ?? null

class Picked {
  /** @param {View} view */
  constructor(view) {
    this.view = view
    this.ends = new AbortController()
    /** The last press was in such a table. What begins in the text is the editor's own. */
    this.mine = false
    /** What the browser selects, before the page is drawn anew. @type {Shown | null} */
    this.held = null
    const { signal } = this.ends
    view.contentDOM.addEventListener('pointerdown', (e) => {
      this.mine = !canType(view.state) && e.target instanceof Node && around(e.target, '.md-table') !== null
    }, { capture: true, signal })
    document.addEventListener('selectionchange', () => this.follow(), { signal })
  }

  destroy() {
    this.ends.abort()
  }

  update() {
    this.held = this.mine ? this.shown() : null
  }

  /**
   * The document's selection is what CodeMirror itself read on the page. It does so in any frame, before the browser says that something
   * else is selected and also after `follow` has heard of it, and takes every place in a table for the table's start.
   */
  roughly() {
    const { view } = this
    const now = this.mine ? getSelection() : null
    if (!now?.anchorNode || !now.focusNode) return false
    if (!view.contentDOM.contains(now.anchorNode) || !view.contentDOM.contains(now.focusNode)) return false
    const { anchor, head } = view.state.selection.main
    return anchor === view.posAtDOM(now.anchorNode, now.anchorOffset) && head === view.posAtDOM(now.focusNode, now.focusOffset)
  }

  /** What the browser selects. @returns {Shown | null} */
  shown() {
    const now = getSelection()
    if (now === null || now.isCollapsed || now.anchorNode === null || now.focusNode === null) return null
    const { startContainer, startOffset } = now.getRangeAt(0)
    const up = startContainer === now.focusNode && startOffset === now.focusOffset
    return { ends: [now.anchorNode, now.anchorOffset, now.focusNode, now.focusOffset], up }
  }

  /** The document selects what the browser does. */
  follow() {
    const { view } = this
    const now = this.mine && !canType(view.state) ? getSelection() : null
    if (now === null) return
    const range = now.rangeCount > 0 ? now.getRangeAt(0) : null
    if (range && !(view.contentDOM.contains(range.startContainer) && view.contentDOM.contains(range.endContainer))) return
    const { main } = view.state.selection
    // After a click a browser may have no place at all in what nobody types in.
    const { from, to } = range === null ? { from: main.from, to: main.from } : range.collapsed ? this.caret(range) : this.read(range)
    if (main.from !== from || main.to !== to) view.dispatch({ selection: { anchor: from, head: to }, annotations: byHand.of(true) })
  }

  /** @param {Range} range */
  read(range) {
    const [a, b] = [this.end(range, true), this.end(range, false)]
    // All that one sees of a cell is all of it, with its marks. Of a part one takes just the letters.
    const one = a.cell !== undefined && a.cell === b.cell
    const from = a.cell && a.edge && (!one || b.edge) ? a.cell.from : a.pos
    const to = b.cell && b.edge && (!one || a.edge) ? b.cell.to : b.pos
    return { from, to: Math.max(from, to) }
  }

  /** Where a click was: nothing is selected any more. @param {Range} range */
  caret({ startContainer: node, startOffset: offset }) {
    const { view } = this
    const table = around(node, '.md-table')
    const td = around(node, 'td, th')
    const cell = table && this.cells(table).find((x) => x.td === td)?.cell
    const part = parts.get(node)
    const pos = table === null ? view.posAtDOM(node, offset) : !cell ? view.posAtDOM(table)
      : cell.from + (part === undefined ? 0 : Math.min(part.to, part.from + offset))
    return { from: pos, to: pos }
  }

  /** @param {Element} table */
  cells(table) {
    const { state } = this.view
    const found = foundAt(state, this.view.posAtDOM(table))
    const rows = found === null ? [] : tableOf(state, found).rows
    return gridOf(table).flatMap((tds, r) => tds.map((td, c) => ({ td, cell: rows[r]?.cells[c] })))
  }

  /**
   * An end of the selection in the document. In a table it is at a letter that is selected: a browser likes to end a selection where the
   * next cell begins, and that cell is not meant.
   * @param {Range} range @param {boolean} first @returns {End}
   */
  end(range, first) {
    const { view } = this
    const [node, offset] = first ? [range.startContainer, range.startOffset] : [range.endContainer, range.endOffset]
    const table = around(node, '.md-table')
    if (table === null) return { pos: view.posAtDOM(node, offset) }
    const cells = this.cells(table)
    for (const { td, cell } of first ? cells : cells.toReversed()) {
      if (cell === undefined) continue
      const texts = textsOf(td)
      const last = first ? texts[0] : texts.at(-1)
      for (const text of first ? texts : texts.toReversed()) {
        const { node: t, part } = text
        const end = first ? t.length : 0
        if ((node === t && offset === end) || (first ? range.comparePoint(t, end) < 0 : range.comparePoint(t, end) > 0)) continue
        const at = node === t ? offset : t.length - end
        const pos = cell.from + (part.whole ? (first ? part.from : part.to) : part.from + at)
        return { pos, cell, edge: text === last && at === t.length - end }
      }
    }
    const found = foundAt(view.state, view.posAtDOM(table))
    return { pos: (first ? found?.to : found?.from) ?? view.posAtDOM(table) }
  }

  /**
   * What was selected is still so when its cells or lines were drawn anew: the note that one begins to write does that. The browser loses
   * an end also when its piece of a line was only taken out and put back.
   */
  stay() {
    const { held, view } = this
    this.held = null
    const now = held && this.shown()
    if (held === null || (now !== null && held.ends.every((x, i) => x === now.ends[i]))) {
      if (this.roughly()) this.follow()
      return
    }
    const { from, to, empty } = view.state.selection.main
    const [a, b] = [this.spot(from, true), this.spot(to, false)]
    if (empty || a === null || b === null) return
    // The end that the mouse may still move stays the one it moves.
    getSelection()?.setBaseAndExtent(...(held.up ? b : a), ...(held.up ? a : b))
  }

  /** Where a place of the document is on the page. @param {number} pos @param {boolean} first @returns {[Node, number] | null} */
  spot(pos, first) {
    const { view } = this
    const at = placeAt(view.state, pos)
    if (at === null) {
      const { node, offset } = view.domAtPos(pos)
      return [node, offset]
    }
    const td = tdOf(view, at.found.from, at.r, at.c)
    if (td === null || at.cell === undefined) return null
    const [texts, n] = [textsOf(td), pos - at.cell.from]
    const text = first ? texts.find((x) => x.part.to > n) : texts.findLast((x) => x.part.from < n)
    if (text === undefined) return null
    const { node, part } = text
    return [node, part.whole ? (first ? 0 : node.length) : Math.max(0, Math.min(n - part.from, node.length))]
  }
}
/** Selecting in a table that is only read. */
export const picked = ViewPlugin.fromClass(Picked)
