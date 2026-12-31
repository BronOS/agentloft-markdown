// A table as it is drawn in place of its lines. Its cells show what their text means; the one that is typed in has an editor of its own
// (`cells.js`), and whatever else changes around it, its element stays where it is on the page: so the caret stays, and a word that an
// input method is about to make.

import * as sdk from '/sdk/1/editor.js'
import { beside, followAt } from '../follow.js'
import { addressOf } from '../live/refs.js'
import { meaningOf, says } from '../links.js'
import { Picture } from '../pictures.js'
import { noteMarks } from '../notes.js'
import { isGone } from '../there.js'
import { cells } from './cells.js'
import { fromSource } from './edits.js'
import { foundAt, placeAt, tableOf, tables } from './found.js'
import { Handles, handlesOf } from './handles.js'

const { WidgetType } = sdk.view
const { getSearchQuery, searchPanelOpen } = sdk.search
const { syntaxTree } = sdk.language

/** @typedef {import('../live/lines.js').State} State */
/** @typedef {import('../live/lines.js').Node} Node */
/** @typedef {import('../live/lines.js').View} View */
/** @typedef {import('./edits.js').Table} Table */
/** @typedef {import('./edits.js').Cell} Cell */
/** @typedef {import('./found.js').Frame} Frame */
/** @typedef {import('./found.js').Found} Found */
/** @typedef {HTMLTableCellElement} Td */
/** A part of a cell's text that is marked, by its places in the document. @typedef {{ from: number, to: number, name: string }} Mark */

/** @param {string} tag @param {string} [name] */
const make = (tag, name = '') => {
  const out = document.createElement(tag)
  if (name !== '') out.className = name
  return out
}

// ── A cell ──

/** Where in its cell's text a link or a picture begins. @type {WeakMap<Element, number>} */
const begins = new WeakMap()
/**
 * Which part of its cell's text a piece of the page's text shows. `whole`: one sign that stands for several, `|` for `\|`.
 * @typedef {{ from: number, to: number, whole: boolean }} Part
 */
/** @type {WeakMap<object, Part>} */
export const parts = new WeakMap()
/** What a cell shows, to know whether it is to be drawn again. @type {WeakMap<Td, string>} */
const shows = new WeakMap()
/** The pictures in a cell, which give their bytes back. @type {WeakMap<Td, (() => void)[]>} */
const ends = new WeakMap()

/** What is found in a cell with the find bar, and the hit that one is at. @param {State} state @param {Cell} cell @returns {Mark[]} */
function hitsIn(state, { from, to }) {
  if (!searchPanelOpen(state)) return []
  const query = getSearchQuery(state)
  const { main } = state.selection
  /** @type {Mark[]} */
  const out = []
  let at = false
  if (query.search !== '' && query.valid && from < to) {
    const hits = query.getCursor(state, from, to)
    for (let hit = hits.next(); !hit.done; hit = hits.next()) {
      const { value } = hit
      if (value.from === value.to) break
      const here = value.from === main.from && value.to === main.to
      at ||= here
      out.push({ from: value.from, to: value.to, name: here ? 'cm-searchMatch cm-searchMatch-selected' : 'cm-searchMatch' })
    }
  }
  // A hit over several cells, or what was selected before one looked for it.
  if (!at && main.from < to && main.to > from) {
    out.push({ from: Math.max(from, main.from), to: Math.min(to, main.to), name: 'cm-searchMatch cm-searchMatch-selected' })
  }
  return out
}

/** All that is marked in a cell: what is found, and what the person's notes are on. @param {State} state @param {Cell} cell */
const marksIn = (state, cell) => [...hitsIn(state, cell), ...noteMarks(state, cell.from, cell.to)]

/** How a piece inside a line looks. @type {Record<string, string>} */
const LOOKS = { StrongEmphasis: 'md-bold', Emphasis: 'md-italic', Strikethrough: 'md-struck' }

/** Draws what a cell's text means. A document may come from anybody: its words reach the page as text, and as nothing else. */
class Draw {
  /** @param {View} view @param {Cell} cell @param {boolean} fixed @param {readonly Mark[]} marks */
  constructor(view, cell, fixed, marks) {
    this.view = view
    this.state = view.state
    this.cell = cell
    this.fixed = fixed
    this.marks = marks
    /** @type {(() => void)[]} */
    this.ends = []
  }

  /** @returns {Node} */
  all() {
    const out = /** @type {any} */ (document.createDocumentFragment())
    const { from, to, text } = this.cell
    /** @type {Node | null} */
    let node = from < to ? syntaxTree(this.state).resolveInner(from, 1) : null
    while (node !== null && node.name !== 'TableCell') node = node.parent
    if (node === null) this.plain(text, out)
    else this.inside(node, from, to, out)
    // At its end a line break makes no line to see.
    if (out.lastChild instanceof HTMLBRElement) out.append(make('br'))
    return out
  }

  /**
   * Characters as they are, with what is marked in them.
   * @param {number} from @param {number} to @param {ParentNode} out @param {string} [as] one sign that stands for all of them
   */
  text(from, to, out, as) {
    const here = this.marks.filter((m) => m.to > from && m.from < to)
    const cuts = as !== undefined ? [] : here.flatMap((m) => [m.from, m.to]).filter((x) => x > from && x < to).toSorted((a, b) => a - b)
    let at = from
    for (const end of [...cuts, to]) {
      if (end === at) continue
      const words = document.createTextNode(as ?? this.state.sliceDoc(at, end))
      parts.set(words, { from: at - this.cell.from, to: end - this.cell.from, whole: as !== undefined })
      // Two notes may be on the same words, and a hit in them.
      const names = here.filter((m) => m.to > at && m.from < end).flatMap((m) => m.name.split(' '))
      if (names.length === 0) out.append(words)
      else {
        const span = make('span', [...new Set(names)].join(' '))
        span.append(words)
        out.append(span)
      }
      at = end
    }
  }

  /** A text that the parser has not come to yet, or that is no cell to it. @param {string} text @param {ParentNode} out */
  plain(text, out) {
    const { from, to } = this.cell
    let at = from
    for (const { 0: all, index } of text.matchAll(/\\[^]|<br[ \t]*\/?>/gi)) {
      const says = fromSource(all)
      if (says === all) continue
      this.text(at, from + index, out)
      at = from + index + all.length
      this.text(from + index, at, out, says)
    }
    this.text(at, to, out)
  }

  /** The pieces of a node and the text between them. @param {Node} node @param {number} from @param {number} to @param {ParentNode} out */
  inside(node, from, to, out) {
    let at = from
    for (let n = node.firstChild; n !== null && n.from < to; n = n.nextSibling) {
      if (n.from < at || n.to > to) continue
      this.text(at, n.from, out)
      this.piece(n, out)
      at = n.to
    }
    this.text(at, to, out)
  }

  /** @param {Node} n @param {ParentNode} out */
  piece(n, out) {
    const { state } = this
    const { name, from, to, firstChild: a, lastChild: b } = n
    if (name in LOOKS && a !== null && b !== null && a.to < b.from) {
      const span = make('span', LOOKS[name])
      this.inside(n, a.to, b.from, span)
      return out.append(span)
    }
    if (name === 'InlineCode' && a !== null && b !== null && a.to < b.from) {
      const room = /^\s.*\S.*\s$/s.test(state.sliceDoc(a.to, b.from)) ? 1 : 0
      const code = make('span', 'md-code')
      for (let at = a.to + room, end = b.from - room; at < end;) {
        const pipe = state.sliceDoc(at, end).indexOf('\\|')
        this.text(at, pipe < 0 ? end : at + pipe, code)
        if (pipe >= 0) this.text(at + pipe, at + pipe + 2, code, '|')
        at = pipe < 0 ? end : at + pipe + 2
      }
      return out.append(code)
    }
    if (name === 'Escape') return this.text(from, to, out, state.sliceDoc(from + 1, to))
    if (name === 'HTMLTag' && /^<br\s*\/?>$/i.test(state.sliceDoc(from, to))) return out.append(make('br'))
    if (name === 'Image' && this.picture(n, out)) return
    const address = name === 'Image' ? null : addressOf(state, n)
    const goes = address && meaningOf(address.text, address.bare)
    if (goes) {
      const gone = isGone(state, goes)
      const link = make('span', gone ? 'md-link md-gone' : 'md-link')
      link.title = says(goes, gone)
      link.setAttribute('role', 'link')
      if (this.fixed) link.tabIndex = 0
      begins.set(link, from - this.cell.from)
      const [open, close] = name === 'URL' ? [] : n.getChildren('LinkMark')
      if (open !== undefined && close !== undefined && open.to < close.from) this.inside(n, open.to, close.from, link)
      else this.text(address?.from ?? from, address?.to ?? to, link)
      return out.append(link)
    }
    // Anything else is as it is written, with the pieces in it.
    if (a === null) this.text(from, to, out)
    else this.inside(n, from, to, out)
  }

  /** @param {Node} n @param {ParentNode} out */
  picture(n, out) {
    const { state, view } = this
    const [open, close] = n.getChildren('LinkMark')
    const address = addressOf(state, n)
    const to = address && meaningOf(address.text)
    if (!open || !close || (to?.kind !== 'web' && (to?.kind !== 'file' || to.folder))) return false
    const link = n.parent?.name === 'Link' ? addressOf(state, n.parent) : null
    const goes = link && meaningOf(link.text)
    const words = fromSource(state.sliceDoc(open.to, close.from)).replace(/\s+/g, ' ').trim()
    const picture = new Picture(to, words, { alone: false, linked: goes ? says(goes) : '', stop: this.fixed })
    const dom = picture.toDOM(view)
    begins.set(dom, n.from - this.cell.from)
    this.ends.push(() => picture.destroy(dom))
    out.append(dom)
    return true
  }
}

/**
 * What a cell shows, in one text: the same as long as it needs no drawing.
 * @param {State} state @param {Cell} cell @param {readonly Mark[]} marks
 */
function keyOf(state, { from, to, text }, marks) {
  /** @type {string[]} */
  const links = []
  if (/[[<:@.]/.test(text)) {
    syntaxTree(state).iterate({
      from,
      to,
      enter(n) {
        if (n.from < from || n.to > to) return
        const address = addressOf(state, n.node)
        const goes = address && meaningOf(address.text, address.bare)
        if (goes) links.push(says(goes, isGone(state, goes)))
      },
    })
  }
  return JSON.stringify([text, marks.map((m) => [m.from - from, m.to - from, m.name]), links])
}

const EMPTY = { start: 0, from: 0, to: 0, end: 0, text: '' }

/**
 * Draws a cell that nobody types in.
 * @param {View} view @param {Td} td @param {Cell | undefined} cell @param {boolean} fixed
 * @param {boolean} [again] also when nothing about it seems to be new
 */
export function drawCell(view, td, cell = EMPTY, fixed, again = true) {
  const marks = marksIn(view.state, cell)
  const key = keyOf(view.state, cell, marks)
  if (!again && shows.get(td) === key) return
  shows.set(td, key)
  const draw = new Draw(view, cell, fixed, marks)
  const box = make('div', 'md-cell')
  try {
    box.append(/** @type {any} */ (draw.all()))
  } catch (e) {
    console.error('Markdown: a cell is shown as it is written', e)
    box.replaceChildren(cell.text)
  }
  td.replaceChildren(box)
  for (const end of ends.get(td) ?? []) end()
  ends.set(td, draw.ends)
}

// ── A table ──

/** What is on the page of a table. */
/** @typedef {{ view: View, widget: Drawn, grid: Td[][], head: HTMLElement, body: HTMLElement }} Shown */
/** @type {WeakMap<HTMLElement, Shown>} */
const shown = new WeakMap()

/**
 * The cell's element, when its table is on the page.
 * @param {View} view @param {number} from the table's @param {number} r @param {number} c
 */
export function tdOf(view, from, r, c) {
  for (const dom of view.contentDOM.querySelectorAll(':scope > .md-table')) {
    if (view.posAtDOM(dom) === from) return shown.get(/** @type {HTMLElement} */ (dom))?.grid[r]?.[c] ?? null
  }
  return null
}

/** The cells of a table that is on the page, by rows. @param {Element} dom */
export const gridOf = (dom) => shown.get(/** @type {HTMLElement} */ (dom))?.grid ?? []

/**
 * A note on what no cell shows, the line of dashes, is seen on all of the table.
 * @param {State} state @param {Element} dom @param {Found} found
 */
function noteAll(state, dom, found) {
  const { rows } = tableOf(state, found)
  const all = noteMarks(state, found.from, found.to)
    .find((n) => !rows.some((row) => row.cells.some((c) => c.from < c.to && n.from < c.to && n.to > c.from)))
  const scroll = /** @type {HTMLElement} */ (dom.querySelector('.md-scroll'))
  scroll.className = all === undefined ? 'md-scroll' : `md-scroll ${all.name}`
}

/**
 * Draws again what is another thing now though its text is not: a link to a file that is there, what is found, a note.
 * @param {View} view
 */
export function drawAgain(view) {
  const on = view.plugin(cells)?.now
  for (const dom of view.contentDOM.querySelectorAll(':scope > .md-table')) {
    const [is, found] = [shown.get(/** @type {HTMLElement} */ (dom)), foundAt(view.state, view.posAtDOM(dom))]
    if (is === undefined || found === null) continue
    const { rows } = tableOf(view.state, found)
    // What is found in the line of dashes is in no cell, so all of the table is marked.
    const { main } = view.state.selection
    const all = searchPanelOpen(view.state) && !main.empty && main.from >= found.from && main.to <= found.to
      && !rows.some((row) => row.cells.some((c) => main.from < c.to && main.to > c.from))
    dom.classList.toggle('md-hit', all)
    noteAll(view.state, dom, found)
    is.grid.forEach((row, r) => row.forEach((td, c) => {
      if (td !== on?.td) drawCell(view, td, rows[r]?.cells[c], is.widget.fixed, false)
    }))
  }
}

/** How far a hand moves in a click, in pixels. */
const STILL = 4

export class Drawn extends WidgetType {
  /** @param {Table} table @param {Frame | null} frame @param {boolean} fixed nobody can type in it */
  constructor(table, frame, fixed) {
    super()
    this.width = table.width
    this.align = table.align.map((side) => side ?? '')
    this.texts = table.rows.map((row) => Array.from({ length: table.width }, (_, c) => row.cells[c]?.text ?? ''))
    this.frame = frame
    this.fixed = fixed
  }

  /** @param {Drawn} other @override */
  eq(other) {
    if (this === other) return true
    return this.fixed === other.fixed && this.width === other.width && this.texts.length === other.texts.length
      && this.align.every((side, c) => side === other.align[c]) && JSON.stringify(this.frame) === JSON.stringify(other.frame)
      && this.texts.every((row, r) => same(row, other.texts[r]))
  }

  /** @override */
  get estimatedHeight() {
    return this.texts.length * 33 + 18
  }

  /**
   * What happens in a table is its own, and not the text's. Where nobody types the keys that are commands (find, select
   * all) are still the text's, and so is Backspace, by which a browser may go to the page before.
   * @param {Event} e @override
   */
  ignoreEvent(e) {
    return !(this.fixed && e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || /^(F\d+|Backspace|Delete)$/.test(e.key)))
  }

  /** @param {View} view @override */
  toDOM(view) {
    const dom = make('div')
    const [around, scroll, table, head, body] = [
      make('div', 'md-around'), make('div', 'md-scroll'), make('table'), make('thead'), make('tbody'),
    ]
    if (this.fixed) {
      // So that one gets to its right side with the keys.
      scroll.tabIndex = 0
      scroll.setAttribute('role', 'region')
      scroll.setAttribute('aria-label', 'Table')
    }
    table.append(head, body)
    scroll.append(table)
    around.append(scroll)
    dom.append(around)
    const marks = make('div', 'md-marks')
    marks.setAttribute('aria-hidden', 'true')
    dom.prepend(marks)
    shown.set(dom, { view, widget: this, grid: [], head, body })
    this.listen(view, dom)
    this.fill(view, dom)
    if (!this.fixed) new Handles(view, dom, around, () => shown.get(dom)?.grid ?? [])
    return dom
  }

  /** The table stays on the page, and in it what is the same. @param {HTMLElement} dom @param {View} view @override */
  updateDOM(dom, view) {
    const is = shown.get(dom)
    if (is === undefined || is.widget.fixed !== this.fixed) return false
    const on = view.plugin(cells)?.now
    // The one with the cell that is typed in is no other table's.
    if (on && !on.gone && dom.contains(on.td) !== (this.typedIn(view) !== null) && view.contentDOM.contains(on.td)) return false
    this.fill(view, dom)
    handlesOf(dom)?.changed()
    return true
  }

  /**
   * Where a place of the text is in the table: its cell. Else it is the table's edge to the editor, and agentloft's button to add a note
   * stands there, far from the words.
   * @param {HTMLElement} dom @param {number} pos in the table @override
   */
  coordsAt(dom, pos) {
    const is = shown.get(dom)
    if (is === undefined) return null
    const from = is.view.posAtDOM(dom)
    const at = placeAt(is.view.state, from + pos)
    const td = at?.found.from === from ? is.grid[at.r]?.[at.c] : undefined
    if (td === undefined) return null
    const { left, top, bottom } = td.getBoundingClientRect()
    return { left, right: left, top, bottom }
  }

  /** @param {HTMLElement} dom @override */
  destroy(dom) {
    handlesOf(dom)?.destroy()
    for (const row of shown.get(dom)?.grid ?? []) for (const td of row) forget(td)
  }

  /** The cell that is typed in, when it is one of this table's. @param {View} view */
  typedIn(view) {
    const on = view.plugin(cells)?.now
    return on && !on.gone && foundAt(view.state, on.from)?.widget === this ? on : null
  }

  /** @param {View} view @param {HTMLElement} dom */
  fill(view, dom) {
    const { state } = view
    const is = /** @type {Shown} */ (shown.get(dom))
    const found = state.field(tables).list.find((f) => f.widget === this)
    if (found === undefined) return
    const { rows } = tableOf(state, found)
    const on = this.typedIn(view)
    const old = is.widget
    this.look(dom)

    /** @param {number} r @param {number} c */
    const cell = (r, c) => {
      const td = /** @type {Td} */ (make(r === 0 ? 'th' : 'td'))
      if (r === 0) td.setAttribute('scope', 'col')
      drawCell(view, td, rows[r]?.cells[c], this.fixed)
      return td
    }
    /** @param {number} r */
    const row = (r) => {
      const tr = make('tr')
      const tds = Array.from({ length: this.width }, (_, c) => cell(r, c))
      tr.append(...tds)
      return tds
    }
    /** @param {Td[]} tds @param {number} r @param {number} was the row that they were */
    const again = (tds, r, was) => tds.forEach((td, c) => {
      if (td !== on?.td && (old.texts[was]?.[c] !== this.texts[r]?.[c] || td.classList.contains('md-on'))) {
        drawCell(view, td, rows[r]?.cells[c], this.fixed)
        td.classList.remove('md-on')
      }
    })

    // The row that one types in is the same one, wherever it went; else the header is.
    let pivot = is.grid.findIndex((tds) => on !== null && tds.includes(on.td))
    const [from, to] = [Math.max(0, pivot), pivot < 0 ? 0 : on?.r ?? 0]
    /** @type {Td[][]} */
    let grid
    const columns = is.grid[0]?.length ?? 0
    if (columns === 0 || (from === 0) !== (to === 0)) {
      grid = this.texts.map((_, r) => row(r))
      pivot = -1
    } else if (columns !== this.width || (pivot >= 0 && is.grid[pivot]?.[on?.c ?? 0] !== on?.td)) {
      // Other columns, or in another order: only the cell that is typed in is the same.
      grid = this.texts.map((_, r) => (pivot >= 0 && r === to && on !== null
        ? Array.from({ length: this.width }, (_, c) => (c === on.c ? on.td : cell(r, c))) : row(r)))
      if (pivot >= 0 && on !== null) {
        // Around it, so that it is not moved.
        const tr = /** @type {HTMLElement} */ (on.td.parentElement)
        for (const td of Array.from(tr.children)) if (td !== on.td) forget(/** @type {Td} */ (td), true)
        on.td.before(.../** @type {Td[]} */ (grid[to]).slice(0, on.c))
        on.td.after(.../** @type {Td[]} */ (grid[to]).slice(on.c + 1))
      }
    } else {
      // Rows that are the same at both ends stay; what is between them is another one.
      /** @param {number} a @param {number} b the old rows @param {number} x @param {number} y the new ones */
      const part = (a, b, x, y) => {
        const top = []
        const bottom = []
        while (a < b && x < y && same(old.texts[a], this.texts[x])) top.push(keep(a++, x++))
        while (a < b && x < y && same(old.texts[b - 1], this.texts[y - 1])) bottom.unshift(keep(--b, --y))
        // As many as before are the same rows with other words.
        while (a < b && x < y && b - a === y - x) top.push(keep(a++, x++))
        return [...top, ...Array.from({ length: y - x }, (_, i) => row(x + i)), ...bottom]
      }
      const keep = (/** @type {number} */ was, /** @type {number} */ r) => {
        const tds = /** @type {Td[]} */ (is.grid[was])
        again(tds, r, was)
        return tds
      }
      grid = from === 0 ? [keep(0, 0), ...part(1, is.grid.length, 1, rows.length)]
        : [keep(0, 0), ...part(1, from, 1, to), keep(from, to), ...part(from + 1, is.grid.length, to + 1, rows.length)]
    }
    place(is.head, grid.slice(0, 1))
    place(is.body, grid.slice(1))
    const now = new Set(grid.flat())
    for (const td of is.grid.flat()) if (!now.has(td)) forget(td)
    grid.forEach((tds) => tds.forEach((td, c) => { td.style.textAlign = this.align[c] ?? '' }))
    shown.set(dom, { ...is, widget: this, grid })
    noteAll(state, dom, found)
    if (on !== null && !dom.contains(on.td)) view.plugin(cells)?.moveTo(/** @type {Td} */ (grid[on.r]?.[on.c]))
  }

  /** What a quote, a list or a callout around it adds. @param {HTMLElement} dom */
  look(dom) {
    const { frame } = this
    const names = ['md-table']
    dom.removeAttribute('style')
    const marks = /** @type {HTMLElement} */ (dom.firstElementChild)
    marks.replaceChildren()
    if (frame !== null) {
      const { indent, bars, callout } = frame
      if (bars.length > 0) names.push('md-quote')
      if (callout !== null) {
        names.push('md-callout', `md-${callout.kind}`)
        if (callout.first) names.push('md-callout-top')
        if (callout.last) names.push('md-callout-end')
        dom.style.setProperty('--callout', `${callout.at}px`)
      }
      dom.style.setProperty('--in', `${indent}px`)
      if (bars.length > 0) {
        dom.style.setProperty('--bars', bars.map(() => 'var(--bar)').join(', '))
        dom.style.setProperty('--bars-at', bars.map((x) => `left calc(var(--before) + ${x}px) top 0`).join(', '))
      }
      for (const { text, dot, at } of frame.marks) {
        const mark = make('span', dot ? 'md-hang md-item md-dot' : 'md-hang md-item md-seen')
        mark.textContent = text
        mark.style.setProperty('--at', `${at}px`)
        marks.append(mark)
      }
    }
    dom.className = names.join(' ')
  }

  /** @param {View} view @param {HTMLElement} dom */
  listen(view, dom) {
    /** The link or the picture that the mouse was pressed on. @type {{ at: Element, x: number, y: number } | null} */
    let press = null
    const goes = (/** @type {Event} */ e) => (e.target instanceof Element && !e.target.closest('.md-table .cm-editor')
      ? e.target.closest('.md-link, .md-goes, .md-frame:is(button), .md-frame button') : null)
    /** @param {Element} at @param {MouseEvent | KeyboardEvent} e */
    const follow = (at, e) => {
      const of = at.closest('.md-picture') ?? at
      const td = /** @type {Td | null} */ (at.closest('td, th'))
      const [cell, offset] = [td && this.cellOf(view, dom, td), begins.get(of)]
      if (!cell?.cell || offset === undefined) return
      const { left, bottom } = at.getBoundingClientRect()
      followAt(view, cell.cell.from + offset, 1, beside(e), { left, bottom })
    }
    dom.addEventListener('mousedown', (e) => {
      const { target } = e
      if (!(target instanceof Element) || target.closest('.md-table .cm-editor, .md-hands')) return
      const at = goes(e)
      press = null
      if (at !== null && e.button === 0 && !e.shiftKey && !e.altKey) {
        // The caret stays where it is. When the keys are not in this page the press brings them: agentloft counts the click only then.
        if (document.hasFocus()) e.preventDefault()
        if (e.detail < 2) press = { at, x: e.clientX, y: e.clientY }
        return
      }
      if (this.fixed || (e.button !== 0 && e.button !== 2)) return
      const td = /** @type {Td | null} */ (target.closest('td, th'))
      if (td === null && target.closest('.md-scroll')) return
      const is = td === null ? this.nearest(view, dom, e) : this.cellOf(view, dom, td)
      if (is === null) return
      const { found, r, c } = is
      if (e.button === 0) e.preventDefault()
      view.plugin(cells)?.open(found, r, c, { x: e.clientX, y: e.clientY }, e)
    })
    // Before a picture hears of it, which knows its place only in a text.
    dom.addEventListener('click', (e) => {
      const at = goes(e)
      if (at === null) return
      e.stopPropagation()
      const still = press !== null && Math.hypot(e.clientX - press.x, e.clientY - press.y) < STILL
      // A key on a button in a picture makes a click as well.
      if (e.detail === 0 || (press?.at === at && still)) follow(at, e)
      press = null
    }, { capture: true })
    dom.addEventListener('keydown', (e) => {
      const at = goes(e)
      if (e.key !== 'Enter' || e.repeat || at === null || at !== document.activeElement || at instanceof HTMLButtonElement) return
      e.preventDefault()
      e.stopPropagation()
      follow(at, e)
    }, { capture: true })
  }

  /** @param {View} view @param {HTMLElement} dom @param {Td} td */
  cellOf(view, dom, td) {
    const found = foundAt(view.state, view.posAtDOM(dom))
    const r = shown.get(dom)?.grid.findIndex((row) => row.includes(td)) ?? -1
    const c = shown.get(dom)?.grid[r]?.indexOf(td) ?? -1
    return found === null || r < 0 ? null : { found, r, c, cell: tableOf(view.state, found).rows[r]?.cells[c] }
  }

  /** Beside a table the nearest cell is meant. @param {View} view @param {HTMLElement} dom @param {MouseEvent} e */
  nearest(view, dom, { clientX: x, clientY: y }) {
    const rows = shown.get(dom)?.grid ?? []
    const row = rows.find((tds) => y <= (tds[0]?.getBoundingClientRect().bottom ?? 0)) ?? rows.at(-1)
    const td = x < dom.getBoundingClientRect().left + dom.clientWidth / 2 ? row?.[0] : row?.at(-1)
    return td === undefined ? null : this.cellOf(view, dom, td)
  }
}

/** @param {readonly string[] | undefined} a @param {readonly string[] | undefined} b */
const same = (a, b) => a !== undefined && b !== undefined && a.length === b.length && a.every((x, i) => x === b[i])

/** @param {Td} td @param {boolean} [away] it leaves the page at once */
function forget(td, away = false) {
  for (const end of ends.get(td) ?? []) end()
  ends.delete(td)
  if (away) td.remove()
}

/** Puts these rows into a part of a table; those that are there already are not moved. @param {HTMLElement} part @param {Td[][]} rows */
function place(part, rows) {
  const all = rows.map((tds) => /** @type {HTMLElement} */ (tds[0]?.parentElement))
  const stay = new Set(all)
  for (const tr of Array.from(part.children)) if (!stay.has(/** @type {HTMLElement} */ (tr))) tr.remove()
  let next = part.firstChild
  for (const tr of all) {
    if (tr === next) next = next.nextSibling
    else part.insertBefore(tr, next)
  }
}
