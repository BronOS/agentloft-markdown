// The bar over what is selected: bold, italic, struck, code and a link. It comes once the selection is made, not under the mouse that makes
// it, and is gone as soon as one types. agentloft puts a button of its own beside a selection where it takes notes on a file; the page
// cannot see it, so the bar keeps clear of the place where it stands.

import { view as page } from '/sdk/1/view.js'
import * as sdk from '/sdk/1/editor.js'
import { mac } from './follow.js'
import { looksOf, press } from './format.js'
import { icon } from './menu.js'
import { cells } from './tables/cells.js'
import { canType } from './tables/found.js'

const { ViewPlugin } = sdk.view
const { syntaxTree } = sdk.language

/** @typedef {import('./live/lines.js').View} View */
/** @typedef {import('./format.js').Kind} Kind */
/** @typedef {{ left: number, right: number, top: number, bottom: number }} Box */

/** What it does, its name, its key and its element. @type {readonly [Kind | 'link', string, string, string][]} */
const ALL = [
  ['bold', 'Bold', 'B', 'b'], ['italic', 'Italic', 'I', 'em'], ['struck', 'Strikethrough', '', 's'], ['code', 'Code', '', 'span'],
  ['link', 'Link', 'K', ''],
]
/** Of a longer selection nobody waits to hear what looks it has. */
const LONG = 50_000
const GAP = 6
/** agentloft's button: how large it may be, and how far from the lines and from the edge it stands (its `Beside`, in client/src/notes). */
const NOTE = { width: 170, height: 34, gap: 6, edge: 4 }

/**
 * Where the keys are: `null` in the text, the cell when they are in one, and `undefined` when they are in neither.
 * @param {View} view
 */
export function keysIn(view) {
  const on = view.plugin(cells)?.now
  return on?.ed.hasFocus ? on : view.hasFocus ? null : undefined
}

/** @param {Box} a @param {Box} b */
const meet = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/**
 * Where the bar stands: above the selection or below it, clear of what is there already.
 * @param {Box} of the selection, as much of it as one sees @param {{ width: number, height: number }} size
 * @param {Box} room @param {Box[]} taken @returns {{ left: number, top: number }}
 */
export function spotFor(of, { width, height }, room, taken) {
  const left = Math.max(room.left, Math.min(of.left, room.right - width))
  const free = (/** @type {number} */ top) => top >= room.top && top + height <= room.bottom
    && !taken.some((t) => meet({ left, right: left + width, top, bottom: top + height }, t))
  // Beside the selection, or past what stands there. One as high as the screen has no side: then over its end.
  const tops = [of.top - GAP - height, of.bottom + GAP, ...taken.flatMap((t) => [t.top - GAP - height, t.bottom + GAP])]
  const last = room.bottom - height
  const top = tops.find((y) => free(y) && (y + height <= of.top || y >= of.bottom))
    ?? [last, ...taken.map((t) => t.top - GAP - height)].find(free) ?? last
  return { left, top }
}

class Bar {
  /** @param {View} view */
  constructor(view) {
    this.view = view
    /** The mouse still selects. */
    this.held = false
    /** @type {{ state: import('/sdk/1/editor.js').state.EditorState, looks: ReturnType<typeof looksOf> } | undefined} */
    this.known = undefined
    this.ends = new AbortController()
    const { signal } = this.ends
    this.dom = document.createElement('div')
    this.dom.className = 'md-float md-bar'
    this.dom.setAttribute('role', 'toolbar')
    this.dom.setAttribute('aria-label', 'Format the selected text')
    this.dom.hidden = true
    this.buttons = ALL.map(([kind, name, key, tag], n) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'al-ghost'
      button.tabIndex = n === 0 ? 0 : -1
      button.setAttribute('aria-label', name)
      button.title = key === '' ? name : `${name} (${mac ? '⌘' : 'Ctrl+'}${key})`
      if (key !== '') button.setAttribute('aria-keyshortcuts', `${mac ? 'Meta' : 'Control'}+${key}`)
      if (kind === 'link') button.append(icon('link'))
      else {
        const sign = document.createElement(tag)
        sign.textContent = kind === 'code' ? '‹›' : name.charAt(0)
        button.append(sign)
      }
      button.addEventListener('click', () => this.press(kind, button))
      this.dom.append(button)
      return button
    })
    // The keys, and what is selected, stay in the text.
    this.dom.addEventListener('mousedown', (e) => e.preventDefault())
    this.dom.addEventListener('keydown', (e) => this.key(e))
    document.getElementById('page')?.append(this.dom)
    this.refresh = this.refresh.bind(this)
    const soon = () => void setTimeout(this.refresh)
    view.dom.addEventListener('pointerdown', () => {
      this.held = true
      this.dom.hidden = true
    }, { signal, capture: true })
    for (const end of ['pointerup', 'pointercancel']) {
      addEventListener(end, () => {
        this.held = false
        soon()
      }, { signal, capture: true })
    }
    for (const way of ['focusin', 'focusout']) document.addEventListener(way, soon, { signal })
    addEventListener('resize', this.refresh, { signal })
    // Also of a wide table, which scrolls by itself.
    view.dom.addEventListener('scroll', this.refresh, { signal, capture: true, passive: true })
    view.dom.addEventListener('compositionend', soon, { signal })
    view.dom.addEventListener('keydown', (e) => {
      if (e.key !== 'F10' || !e.altKey || this.dom.hidden) return
      e.preventDefault()
      this.buttons.find((b) => b.tabIndex === 0)?.focus()
    }, { signal, capture: true })
    // Else the key would close the overlay that the file is in.
    this.esc = page.onEscape(() => {
      if (!this.dom.contains(document.activeElement)) return false
      this.view.focus()
      return true
    })
  }

  destroy() {
    this.ends.abort()
    this.esc.dispose()
    this.dom.remove()
  }

  /** @param {import('/sdk/1/editor.js').view.ViewUpdate} u */
  update(u) {
    // At once, and not a moment later over the letter that was typed.
    if (u.docChanged && u.state.selection.main.empty) this.dom.hidden = true
    if (u.docChanged || u.selectionSet || u.geometryChanged || syntaxTree(u.state) !== syntaxTree(u.startState)) this.refresh()
  }

  refresh() {
    if (this.ends.signal.aborted) return
    this.view.requestMeasure({ key: this, read: () => this.read(), write: (to) => this.write(to) })
  }

  read() {
    const { view, dom } = this
    const { state } = view
    const { from, to, empty } = state.selection.main
    const cell = keysIn(view)
    if (empty || this.held || !canType(state) || (cell === undefined && !dom.contains(document.activeElement))) return null
    if (view.composing || cell?.ed.composing) return null
    const looks = to - from > LONG ? { on: new Set(), link: false } : this.looksOf(state)
    if (looks === null) return null
    const of = this.box(from, to, cell)
    const text = view.scrollDOM.getBoundingClientRect()
    if (of.bottom <= text.top || of.top >= text.bottom) return null
    const room = { left: 8, right: innerWidth - 8, top: Math.max(text.top, 0) + 4, bottom: Math.min(text.bottom, innerHeight) - 8 }
    const tools = document.getElementById('tools')?.getBoundingClientRect()
    // Above a cell of the first rows a column's handle may stand: then above that, where the table is not covered either.
    const handle = cell?.td.closest('.md-table')?.querySelector('.md-ch')?.getBoundingClientRect()
    if (handle && of.top - GAP - NOTE.height < handle.bottom) of.top = Math.min(of.top, handle.top)
    const taken = [...(tools ? [tools] : []), ...this.note(from, to)]
    const seen = { ...of, top: Math.max(of.top, text.top), bottom: Math.min(of.bottom, text.bottom) }
    // It has a size only while it is shown.
    const { hidden } = dom
    dom.hidden = false
    const size = { width: dom.offsetWidth, height: dom.offsetHeight }
    dom.hidden = hidden
    return { ...spotFor(seen, size, room, taken), looks }
  }

  /**
   * Once for each state: a place on the screen is looked for much more often.
   * @param {import('/sdk/1/editor.js').state.EditorState} state
   */
  looksOf(state) {
    if (this.known?.state !== state) this.known = { state, looks: looksOf(state) }
    return this.known.looks
  }

  /**
   * What is selected, on the screen.
   * @param {number} from @param {number} to @param {import('./tables/cells.js').Open | null | undefined} cell @returns {Box}
   */
  box(from, to, cell) {
    const { view } = this
    const [ed, by] = cell ? [cell.ed, cell.from] : [view, 0]
    const at = (/** @type {number} */ pos, /** @type {1 | -1} */ side) => {
      const spot = ed.coordsAtPos(Math.max(0, Math.min(ed.state.doc.length, pos - by)), side)
      if (spot !== null) return spot
      // Far away it is not on the page.
      const line = view.lineBlockAt(pos)
      const { left } = view.contentDOM.getBoundingClientRect()
      return { left, right: left, top: view.documentTop + line.top, bottom: view.documentTop + line.bottom }
    }
    const [a, b] = [at(from, 1), at(to, -1)]
    return { left: Math.min(a.left, b.left), right: b.right, top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) }
  }

  /**
   * agentloft's button, where this file takes notes: its place is counted as agentloft counts it.
   * @param {number} from @param {number} to @returns {Box[]}
   */
  note(from, to) {
    const { view } = this
    if (view.dom.querySelector('.al-notes') === null) return []
    const top = view.documentTop + view.lineBlockAt(from).top
    const bottom = view.documentTop + view.lineBlockAt(to).bottom
    const over = top - NOTE.height - NOTE.gap
    const at = over >= NOTE.edge ? over : Math.min(bottom + NOTE.gap, innerHeight - NOTE.height - NOTE.edge)
    const left = Math.max(NOTE.edge, Math.min(view.coordsAtPos(from, 1)?.left ?? 0, innerWidth - NOTE.width - NOTE.edge))
    return [{ left, right: left + NOTE.width, top: at, bottom: at + NOTE.height }]
  }

  /** @param {ReturnType<Bar['read']>} to */
  write(to) {
    const { dom, view } = this
    if (to === null) {
      const had = dom.contains(document.activeElement)
      dom.hidden = true
      if (had) view.focus()
      return
    }
    dom.hidden = false
    dom.style.left = `${to.left}px`
    dom.style.top = `${to.top}px`
    for (const [n, [kind]] of ALL.entries()) {
      const button = this.buttons[n]
      // `disabled` would take the keys from a button that has them.
      if (kind === 'link') button?.setAttribute('aria-disabled', String(!to.looks.link))
      else button?.setAttribute('aria-pressed', String(to.looks.on.has(kind)))
    }
  }

  /** @param {Kind | 'link'} kind @param {HTMLElement} button */
  press(kind, button) {
    if (button.getAttribute('aria-disabled') === 'true') return
    // From the keyboard the bar has the keys, and no cell is open. The address of a link is there to be written.
    if (press(this.view, kind, keysIn(this.view)) && kind === 'link' && button === document.activeElement) this.view.focus()
  }

  /** One stop of Tab; the arrows go along it. @param {KeyboardEvent} e */
  key(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const { buttons } = this
    const now = buttons.findIndex((b) => b === document.activeElement)
    const to = {
      ArrowRight: (now + 1) % buttons.length, ArrowLeft: (now + buttons.length - 1) % buttons.length, Home: 0, End: buttons.length - 1,
    }[e.key]
    if (to === undefined) return
    e.preventDefault()
    for (const [n, b] of buttons.entries()) b.tabIndex = n === to ? 0 : -1
    buttons[to]?.focus()
  }
}

export const bar = ViewPlugin.fromClass(Bar)
