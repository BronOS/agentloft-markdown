// What is around a table that can be typed in: a handle at the row and at the column that one is at, to drag and with a menu, and a `+` at
// the right and at the bottom. All of it lies over the page and takes no room, so nothing moves when it comes. By the keys one gets to it
// from a cell (⌘/), and the arrows go from one to the next.

import { view as page } from '/sdk/1/view.js'
import { icon, pop, unpop } from '../menu.js'
import { cells } from './cells.js'
import {
  addColumn, addRow, alignColumn, deleteColumn, deleteRow, deleteTable, fromSource, lineUp, moveColumn, moveRow,
} from './edits.js'
import { canType, chosen, foundAt, tableOf } from './found.js'

/** @typedef {import('../live/lines.js').View} View */
/** @typedef {import('./edits.js').Side} Side */
/** @typedef {import('./edits.js').Change} Change */
/** @typedef {import('./edits.js').Table} Table */
/** @typedef {import('./found.js').Found} Found */
/** @typedef {{ r: number, c: number }} At */
/** @typedef {'row' | 'column'} Kind */
/**
 * A row or a column that is dragged.
 * @typedef {object} Drag
 * @property {Kind} kind
 * @property {number} id the pointer's
 * @property {number} x where it is now
 * @property {number} y
 * @property {number} from
 * @property {number} to where it goes when it is let go; the same as `from` where nothing happens
 * @property {boolean} on the hand has moved: until then it may be a click
 * @property {AbortController} ends
 */

/** How far a hand moves in a click, in pixels. */
const STILL = 4
/** So near an edge what is dragged scrolls the table or the text, and so far at most in a frame. */
const [EDGE, FAST] = [36, 14]
/** So long one may read that a table is lined up. */
const READ_MS = 4000

/** @type {WeakMap<Element, Handles>} */
const all = new WeakMap()
/** The handles of the table that an element is in. @param {Element | null} [at] */
export const handlesOf = (at) => all.get(at?.closest('.md-table') ?? document.body)
/** The keys are on a handle or on a `+`. */
export const onHandle = () => (document.activeElement?.closest('.md-hands') ? handlesOf(document.activeElement) : undefined)

export class Handles {
  /**
   * @param {View} view @param {HTMLElement} dom the table's element @param {HTMLElement} around what is as large as one sees of the table
   * @param {() => HTMLTableCellElement[][]} grid its cells as they are now
   */
  constructor(view, dom, around, grid) {
    this.view = view
    this.dom = dom
    this.around = around
    this.scroll = /** @type {HTMLElement} */ (around.querySelector('.md-scroll'))
    this.grid = grid
    /** The cell whose row and column the handles are for: the last one that the mouse or the caret came to. @type {At} */
    this.at = { r: 0, c: 0 }
    /** @type {Drag | null} */
    this.drag = null
    /** The handle whose menu is open. @type {HTMLButtonElement | null} */
    this.open = null
    /** Its menu: of one handle a second one may be open before one hears that the first is gone. @type {HTMLElement | null} */
    this.shown = null
    /** Where the mouse is, as far as the table heard of it. */
    this.mouse = { x: -1, y: -1 }
    /** What the press that is a click now began as: a drag, or the end of an open menu. */
    this.spent = false

    /** @param {string} name @param {'grip' | 'plus'} picture @param {string} title @param {() => void} press */
    const button = (name, picture, title, press) => {
      const out = document.createElement('button')
      out.type = 'button'
      out.className = name
      out.title = title
      out.setAttribute('aria-label', title)
      out.tabIndex = -1
      out.append(icon(picture))
      // The caret stays where it is. When the keys are not in this page the press brings them.
      // What the press before it did is over. That of a handle says more (`press`).
      out.addEventListener('pointerdown', () => { this.spent = false })
      out.addEventListener('mousedown', (e) => document.hasFocus() && e.preventDefault())
      out.addEventListener('click', (e) => {
        // A key makes a click as well, which no press began.
        if (e.detail === 0 || !this.spent) press()
      })
      return out
    }
    this.column = button('md-ch', 'grip', 'Column', () => this.menu('column'))
    this.row = button('md-rh', 'grip', 'Row', () => this.menu('row'))
    const more = [
      button('md-ac', 'plus', 'Add a column',
        () => this.act((_, t) => addColumn(t, t.width), (t) => ({ r: 0, c: t.width }), 'input.table')),
      button('md-ar', 'plus', 'Add a row',
        () => this.act((s, t) => addRow(s, t, t.rows.length), (t) => ({ r: t.rows.length, c: 0 }), 'input.table')),
    ]
    this.buttons = [this.column, this.row, ...more]
    for (const [handle, kind] of /** @type {const} */ ([[this.column, 'column'], [this.row, 'row']])) {
      handle.setAttribute('aria-haspopup', 'menu')
      handle.setAttribute('aria-expanded', 'false')
      handle.addEventListener('pointerdown', (e) => this.press(e, handle, kind))
    }
    const bar = document.createElement('div')
    bar.className = 'md-hands'
    bar.setAttribute('role', 'toolbar')
    bar.setAttribute('aria-label', 'Rows and columns')
    bar.append(...this.buttons)
    bar.addEventListener('keydown', (e) => this.key(e))
    /** Where what is dragged would go. */
    this.line = document.createElement('div')
    this.line.className = 'md-drop'
    this.line.hidden = true
    around.append(bar, this.line)

    const near = (/** @type {Event} */ e) => {
      const td = e.target instanceof Element ? e.target.closest('td, th') : null
      const still = e instanceof PointerEvent && !this.moved(e)
      if (td === null || this.drag !== null || this.open !== null) return
      // The table moves under a mouse that lies still, and the browser says that it came to another cell. While the keys are on a handle
      // it stays what it is: else the next key would be for another row.
      if (still && this.buttons.some((b) => b === document.activeElement)) return
      const r = this.grid().findIndex((row) => row.some((x) => x === td))
      if (r >= 0) this.go({ r, c: /** @type {HTMLTableCellElement} */ (td).cellIndex })
    }
    dom.addEventListener('pointerover', near)
    dom.addEventListener('pointermove', (e) => void this.moved(e))
    dom.addEventListener('focusin', near)
    this.scroll.addEventListener('scroll', () => this.place())
    // Also the first time, once the table is on the page.
    this.sizes = new ResizeObserver(() => this.place())
    this.sizes.observe(this.scroll)
    const [table] = this.scroll.children
    if (table !== undefined) this.sizes.observe(table)
    all.set(dom, this)
  }

  destroy() {
    this.sizes.disconnect()
    this.stop()
    if (this.open !== null) unpop()
  }

  /** Whether the mouse is at another place than it was. @param {PointerEvent} e */
  moved({ clientX: x, clientY: y }) {
    const { mouse } = this
    this.mouse = { x, y }
    return x !== mouse.x || y !== mouse.y
  }

  /** The table is another one now: what was begun was meant for the one before. */
  changed() {
    this.stop()
    if (this.open !== null) unpop()
    this.place()
  }

  // ── Where they are ──

  /** @param {At} at */
  go(at) {
    this.at = at
    this.place()
  }

  /** Puts the handles beside their row and column, when the page is laid out. */
  place() {
    this.view.requestMeasure({
      key: this,
      read: () => {
        const grid = this.grid()
        const r = Math.min(this.at.r, grid.length - 1)
        const c = Math.min(this.at.c, (grid[0]?.length ?? 0) - 1)
        const td = grid[r]?.[c]
        if (td === undefined || !this.around.isConnected) return null
        this.at = { r, c }
        const [cell, box] = [td.getBoundingClientRect(), this.around.getBoundingClientRect()]
        // In a wide table the middle of what one sees of the column.
        const [left, right] = [Math.max(cell.left, box.left), Math.min(cell.right, box.right)]
        const x = Math.max(0, Math.min((left + right) / 2 - box.left - 13, box.width - 26))
        return { x, y: cell.top - box.top + cell.height / 2 - 12, away: right - left < 12 }
      },
      write: (is) => {
        if (is === null) return
        this.column.style.left = `${is.x}px`
        this.column.classList.toggle('md-away', is.away)
        this.row.style.top = `${is.y}px`
        this.row.classList.toggle('md-still', this.at.r === 0)
        this.name()
      },
    })
  }

  /** What a screen reader calls them. */
  name() {
    const { r, c } = this.at
    const found = this.found()
    if (found === null) return
    const name = fromSource(tableOf(this.view.state, found).rows[0]?.cells[c]?.text ?? '').trim()
    this.column.setAttribute('aria-label', name === '' ? `Column ${c + 1}` : `Column: ${name}`)
    this.row.setAttribute('aria-label', r === 0 ? 'Header row' : `Row ${r}`)
  }

  /** @returns {Found | null} */
  found() {
    return this.view.contentDOM.contains(this.dom) ? foundAt(this.view.state, this.view.posAtDOM(this.dom)) : null
  }

  // ── By the keys ──

  /** From a cell to its handles. @param {At} at */
  enter(at) {
    this.go(at)
    this.name()
    this.column.focus({ preventScroll: true })
    return true
  }

  /** And back to it. */
  back() {
    const [found, { state }] = [this.found(), this.view]
    const place = chosen(state)
    const same = place !== null && place.found === found && place.r === this.at.r && place.c === this.at.c
    this.view.plugin(cells)?.open(found, this.at.r, this.at.c, same ? state.selection.main : 'end')
    return true
  }

  /** @param {KeyboardEvent} e */
  key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const { length } = this.buttons
    const now = this.buttons.findIndex((b) => b === document.activeElement)
    const to = { ArrowRight: (now + 1) % length, ArrowLeft: (now + length - 1) % length, Home: 0, End: length - 1 }[e.key]
    if (to !== undefined) this.buttons[to]?.focus({ preventScroll: true })
    else if (e.key === 'Tab') this.back()
    else if (e.key === 'ArrowDown' && now < 2) this.menu(now === 0 ? 'column' : 'row')
    else return
    e.preventDefault()
  }

  // ── What they do ──

  /**
   * One change of the table, which is one step to undo, and the caret goes on in a cell of it.
   * @param {(state: View['state'], table: Table) => Change[]} edit
   * @param {(table: Table, seat: At) => At | null} to `seat` is the cell that one is in now; null when there is no table after it
   * @param {string} event
   * @param {{ kind?: Kind, same?: boolean, goes?: { from: number, to: number }, all?: boolean }} [how] `kind`: what is changed, and the
   *   caret's own cell counts when it is in it; `same`: it is the same cell at another place, and the caret stays in its words; `goes`:
   *   the row or the column that goes to another place, or away when that is the same one, and the notes on it with it; `all`: the table
   *   goes away
   * @returns {boolean} whether there was something to change
   */
  act(edit, to, event, { kind, same = false, goes: order, all = false } = {}) {
    const { view, at } = this
    const found = this.found()
    if (found === null || !canType(view.state)) return false
    const table = tableOf(view.state, found)
    const changes = edit(view.state, table)
    const place = chosen(view.state)
    const mine = place !== null && place.found === found && (kind === undefined || (kind === 'row' ? place.r === at.r : place.c === at.c))
    const seat = mine ? { r: place.r, c: place.c } : at
    const goes = to(table, seat)
    const what = all ? /** @type {const} */ ({ kind: 'table', from: 0, to: 0 }) : kind && order && { kind, ...order }
    const move = what && { ...what, head: table.from, lines: table.rows.length + 1 }
    view.plugin(cells)?.edit(found, changes, seat, goes, event, same, move)
    if (goes !== null) this.go(goes)
    return changes.length > 0
  }

  /** A row or a column goes to another place. @param {Kind} kind @param {number} from @param {number} to */
  move(kind, from, to) {
    const how = { kind, same: true, goes: { from, to } }
    if (kind === 'column') this.act((_, t) => moveColumn(t, from, to), (_, { r }) => ({ r, c: to }), 'move.table', how)
    else {
      // One step is what the editor knows as a move of lines: each keeps its own end in a file that mixes them.
      const event = Math.abs(from - to) === 1 ? 'move.line' : 'move.table'
      this.act((s, t) => moveRow(s, t, from, to), (_, { c }) => ({ r: to, c }), event, how)
    }
  }

  /** @param {Kind} kind */
  menu(kind) {
    const found = this.found()
    if (found === null) return
    const table = tableOf(this.view.state, found)
    const handle = this[kind]
    const { left, bottom } = handle.getBoundingClientRect()
    const items = kind === 'row' ? this.ofRow(table) : this.ofColumn(table, { left, bottom })
    handle.setAttribute('aria-expanded', 'true')
    this.around.classList.add('md-busy')
    this.open = handle
    const menu = this.shown = pop({ left, bottom }, handle.getAttribute('aria-label') ?? '', false, items, () => {
      if (this.shown === menu || this.open !== handle) handle.setAttribute('aria-expanded', 'false')
      // Another menu came in its place, before one hears that this one is gone.
      if (this.shown !== menu) return
      this.around.classList.remove('md-busy')
      this.open = this.shown = null
      this.place()
      // The cell that had the keys closed when the menu took them: they go back to where the caret is.
      if (document.hasFocus() && (document.activeElement === null || document.activeElement === document.body)) this.view.focus()
    })
  }

  /** @param {Table} table @param {{ left: number, bottom: number }} spot @returns {import('../menu.js').Item[]} */
  ofColumn({ width, align }, spot) {
    const { c } = this.at
    const insert = (/** @type {number} */ to) => () => void this.act((_, t) => addColumn(t, to), () => ({ r: 0, c: to }), 'input.table')
    /** @param {Side} side @param {string} words @returns {import('../menu.js').Item} */
    const side = (side, words) => ({
      icon: side,
      words,
      on: (align[c] ?? 'left') === side,
      press: () => void this.act((_, t) => alignColumn(t, c, side), (_, { r }) => ({ r, c }), 'input.table',
        { kind: 'column', same: true }),
    })
    return [
      { icon: 'plus', words: 'Insert to the left', press: insert(c) },
      { icon: 'plus', words: 'Insert to the right', press: insert(c + 1) },
      { icon: 'goleft', words: 'Move left', off: c === 0, press: () => this.move('column', c, c - 1) },
      { icon: 'goright', words: 'Move right', off: c === width - 1, press: () => this.move('column', c, c + 1) },
      side('left', 'Align left'),
      side('center', 'Align in the middle'),
      side('right', 'Align right'),
      { icon: 'fit', words: 'Line up the table', press: () => this.lineUp(spot) },
      {
        icon: 'trash',
        words: 'Delete the column',
        off: width === 1,
        press: () => void this.act((_, t) => deleteColumn(t, c), (t, { r }) => ({ r, c: Math.min(c, t.width - 2) }), 'delete.table',
          { kind: 'column', goes: { from: c, to: c } }),
      },
    ]
  }

  /** @param {Table} table @returns {import('../menu.js').Item[]} */
  ofRow({ rows }) {
    const { r } = this.at
    const [head, last] = [r === 0, rows.length - 1]
    const insert = (/** @type {number} */ to) => () => void this.act((s, t) => addRow(s, t, to), () => ({ r: to, c: 0 }), 'input.table')
    return [
      { icon: 'plus', words: 'Insert above', off: head, press: insert(r) },
      { icon: 'plus', words: 'Insert below', press: insert(r + 1) },
      { icon: 'goup', words: 'Move up', off: r < 2, press: () => this.move('row', r, r - 1) },
      { icon: 'godown', words: 'Move down', off: head || r === last, press: () => this.move('row', r, r + 1) },
      {
        icon: 'trash',
        words: 'Delete the row',
        off: head,
        // To the row that comes in its place.
        press: () => void this.act((s, t) => deleteRow(s, t, r), (_, seat) => ({ r: Math.min(r, last - 1), c: seat.c }), 'delete.table',
          { kind: 'row', goes: { from: r, to: r } }),
      },
      { icon: 'trash', words: 'Delete the table', press: () => void this.act(deleteTable, () => null, 'delete.table', { all: true }) },
    ]
  }

  /** Only the source shows it, so it is said. @param {{ left: number, bottom: number }} spot */
  lineUp(spot) {
    const done = this.act(lineUp, (_, seat) => seat, 'input.table', { same: true })
    const says = pop(spot, done ? 'Lined up. Look at Source to see it' : 'The table is lined up already', true, [])
    setTimeout(() => says.isConnected && says.hidePopover(), READ_MS)
  }

  // ── Dragging ──

  /** @param {PointerEvent} e @param {HTMLButtonElement} handle @param {Kind} kind */
  press(e, handle, kind) {
    if (e.button !== 0 || !e.isPrimary || this.drag !== null) return
    // The press closes the menu, and the click does not open it again.
    this.spent = this.open === handle
    // The header stays where it is.
    if (kind === 'row' && this.at.r === 0) return
    handle.setPointerCapture(e.pointerId)
    const from = kind === 'row' ? this.at.r : this.at.c
    const drag = this.drag = { kind, id: e.pointerId, x: e.clientX, y: e.clientY, from, to: from, on: false, ends: new AbortController() }
    const { signal } = drag.ends
    const { clientX: x, clientY: y } = e
    handle.addEventListener('pointermove', (m) => {
      if (m.pointerId !== drag.id) return
      // Let go where nobody told of it.
      if (m.buttons === 0) return this.stop()
      Object.assign(drag, { x: m.clientX, y: m.clientY })
      if (!drag.on && Math.hypot(m.clientX - x, m.clientY - y) < STILL) return
      if (!drag.on) this.begin(drag)
      this.aim(drag)
    }, { signal })
    handle.addEventListener('pointerup', (u) => {
      if (u.pointerId !== drag.id) return
      const { on, to } = drag
      this.stop()
      if (on && to !== from) this.move(kind, from, to)
    }, { signal })
    for (const end of ['pointercancel', 'lostpointercapture']) handle.addEventListener(end, () => this.stop(), { signal })
  }

  /** @param {Drag} drag */
  begin(drag) {
    drag.on = true
    this.spent = true
    unpop()
    this.around.classList.add('md-busy')
    document.documentElement.classList.add('md-dragging')
    for (const td of this.parts(drag.kind, drag.from)) td.classList.add('md-moving')
    // Else the key would close the overlay that the file is in.
    const esc = page.onEscape(() => {
      this.stop()
      return true
    })
    drag.ends.signal.addEventListener('abort', () => esc.dispose())
    const step = () => {
      if (drag.ends.signal.aborted) return
      this.creep(drag)
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  /** The cells of a row or a column. @param {Kind} kind @param {number} n */
  parts(kind, n) {
    const grid = this.grid()
    return kind === 'row' ? grid[n] ?? [] : grid.flatMap((row) => row[n] ?? [])
  }

  /** Near an edge of what one sees, what is beyond it comes. @param {Drag} drag */
  creep(drag) {
    const { kind, x, y } = drag
    const box = kind === 'row' ? this.view.scrollDOM : this.scroll
    const { left, right, top, bottom } = box.getBoundingClientRect()
    const [at, low, high] = kind === 'row' ? [y, Math.max(0, top), Math.min(innerHeight, bottom)]
      : [x, Math.max(0, left), Math.min(innerWidth, right)]
    const over = at < low + EDGE ? at - low - EDGE : at > high - EDGE ? at - high + EDGE : 0
    if (over === 0 || outside(drag)) return
    const by = Math.sign(over) * Math.ceil(Math.min(1, Math.abs(over) / EDGE) * FAST)
    const way = kind === 'row' ? 'scrollTop' : 'scrollLeft'
    const was = box[way]
    // No further than the table goes: the rest of the text is no place for a row.
    if (kind === 'row') {
      const { top: first, bottom: last } = this.around.getBoundingClientRect()
      if (by < 0 ? first >= low + EDGE : last <= high - EDGE) return
    }
    box[way] += by
    if (box[way] !== was) this.aim(drag)
  }

  /** Where it would go now, and the line that says so. @param {Drag} drag */
  aim(drag) {
    const { kind, x, y, from } = drag
    const [row, grid] = [kind === 'row', this.grid()]
    // Nothing goes above the header.
    const first = row ? 1 : 0
    const all = row ? grid.slice(1).flatMap((tds) => tds[0] ?? []) : grid[0] ?? []
    const edges = all.map((td) => {
      const { left, right, top, bottom } = td.getBoundingClientRect()
      return row ? { from: top, to: bottom } : { from: left, to: right }
    })
    const slot = edges.filter((e) => (e.from + e.to) / 2 < (row ? y : x)).length
    const to = outside(drag) ? from : first + (slot > from - first ? slot - 1 : slot)
    drag.to = to
    this.line.hidden = to === from
    if (to === from) return
    const box = this.around.getBoundingClientRect()
    const edge = (slot === 0 ? edges[0]?.from : edges[slot - 1]?.to) ?? 0
    const at = row ? edge - box.top : Math.max(0, Math.min(edge - box.left, box.width))
    this.line.className = `md-drop md-drop-${kind}`
    this.line.style.inset = row ? `${at - 1.5}px 0 auto 0` : `0 auto 0 ${at - 1.5}px`
  }

  /** The drag is over, and nothing has moved. */
  stop() {
    const { drag } = this
    if (drag === null) return
    this.drag = null
    drag.ends.abort()
    if (!drag.on) return
    this.line.hidden = true
    this.around.classList.remove('md-busy')
    document.documentElement.classList.remove('md-dragging')
    for (const td of this.dom.querySelectorAll('.md-moving')) td.classList.remove('md-moving')
    this.place()
  }
}

/** Out of the page nothing is meant: who lets go there wants it to stay. @param {Drag} drag */
const outside = ({ x, y }) => x < 0 || y < 0 || x > innerWidth || y > innerHeight
