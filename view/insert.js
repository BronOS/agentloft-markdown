// The menu that a `/` opens on an empty line: a table, a list, a heading and what else has marks that one may not know. It is only offered.
// Who goes on with a path or a date writes on, and no key is taken from them: it goes away at the first sign that is in no name, and with
// no name found Enter is Enter.

import { view as page } from '/sdk/1/view.js'
import * as sdk from '/sdk/1/editor.js'
import { propertiesEnd, readLine } from './live/lines.js'
import { begin, beginning } from './properties/part.js'
import { parsedTo, tableAt } from './tables/edits.js'
import { canType } from './tables/found.js'

const { countColumn, Prec, StateEffect } = sdk.state
const { Decoration, EditorView, ViewPlugin, keymap } = sdk.view
const { isolateHistory } = sdk.commands

/** @typedef {import('./live/lines.js').State} State */
/** @typedef {import('./live/lines.js').View} View */
/**
 * @typedef {object} Thing
 * @property {string} name
 * @property {string} sign
 * @property {string} hint how it is written
 * @property {string} text what comes, with the caret at `‸`
 * @property {boolean} [over] it needs an empty line between it and words right above
 * @property {boolean} [under] the same below: a line of words there would become a part of it
 */

/** @type {readonly Thing[]} */
export const THINGS = [
  { name: 'Table', sign: '▦', hint: '| … |', text: '| ‸ |  |\n|---|---|\n|  |  |', over: true, under: true },
  { name: 'Checklist', sign: '☑', hint: '- [ ]', text: '- [ ] ‸', under: true },
  { name: 'List', sign: '•', hint: '-', text: '- ‸', over: true, under: true },
  { name: 'Numbered list', sign: '1.', hint: '1.', text: '1. ‸', over: true, under: true },
  { name: 'Heading 1', sign: 'H1', hint: '#', text: '# ‸' },
  { name: 'Heading 2', sign: 'H2', hint: '##', text: '## ‸' },
  { name: 'Heading 3', sign: 'H3', hint: '###', text: '### ‸' },
  { name: 'Code block', sign: '‹›', hint: '```', text: '```ts\n‸\n```' },
  { name: 'Quote', sign: '❝', hint: '>', text: '> ‸', under: true },
  { name: 'Callout', sign: 'i', hint: '> [!NOTE]', text: '> [!NOTE] Note\n> ‸', under: true },
  { name: 'Picture', sign: '▣', hint: '![ ]', text: '![What it shows](images/picture.png)‸' },
  { name: 'Rule', sign: '—', hint: '---', text: '---\n‸', over: true },
]

/** A new property. It comes into the row for it at the top, and not to the line of the `/`. @type {readonly Thing[]} */
const PROPERTY = ['Property', 'Properties'].map((name) => ({ name, sign: '---', hint: 'at the top', text: '' }))

/**
 * Those with these letters in their name, the ones that begin with them first.
 * @param {string} query @param {boolean | null} [has] whether the file has properties; null where nobody can begin one
 */
export function named(query, has = null) {
  const q = query.toLowerCase()
  const begins = (/** @type {Thing} */ t) => Number(t.name.toLowerCase().startsWith(q))
  const all = has === null ? THINGS : [/** @type {Thing} */ (PROPERTY[has ? 0 : 1]), ...THINGS]
  return all.filter((t) => t.name.toLowerCase().includes(q)).toSorted((a, b) => begins(b) - begins(a))
}

/** An empty line, but for the marks of its quotes and the `/`. */
const LEAD = /^[ \t>]*(?=\/$)/
/** What may be a name: `/2026` and `/ ` are none. */
const NAME = /^(?:\p{L}[\p{L}\p{N} ]*)?$/u
const ITEM = /^(?:[-+*]|\d{1,9}[.)])[ \t]/

/**
 * What picking one does to the line that ends in the `/` and what is typed after it.
 * @param {State} state @param {number} at where the `/` is @param {number} to @param {Thing} thing
 */
export function adding(state, at, to, { name, text, over = false, under = false }) {
  const { doc } = state
  const line = doc.lineAt(at)
  const lead = line.text.slice(0, at - line.from)
  const bare = (/** @type {number} */ n) => (n < 1 || n > doc.lines ? '' : doc.line(n).text.replace(/^[ \t>]*/, ''))
  const [above, below] = [bare(line.number - 1), bare(line.number + 1)]
  const list = ITEM.test(text)
  // On the first line of a file a `---` begins its properties.
  const words = line.number === 1 && name === 'Rule' ? text.replace('---', '***') : text
  // An item beside others is one more of their list.
  const first = over && above !== '' && !(list && ITEM.test(above)) ? '\n' : ''
  const last = under && below !== '' && !(list && ITEM.test(below)) ? '\n' : ''
  const all = `${first}${words}${last}`.split('\n').map((l, n) => (n === 0 ? l : `${l === '' ? lead.trimEnd() : lead}${l}`)).join('\n')
  // The empty line above has no more than the marks of its quotes.
  const from = first === '' ? at : line.from + lead.trimEnd().length
  return { change: { from, to, insert: all.replace('‸', '') }, caret: from + all.indexOf('‸') }
}

/** Another one is chosen, or the menu went away. */
const said = StateEffect.define()
const ID = 'md-add'
/** No higher than this, in pixels. */
const HIGH = 326

class Insert {
  /** @param {View} view */
  constructor(view) {
    this.view = view
    /** Where the `/` is, while the menu is open. @type {number | null} */
    this.at = null
    this.query = ''
    /** @type {Thing[]} */
    this.hits = []
    this.now = 0
    this.dom = document.createElement('div')
    this.dom.id = ID
    this.dom.className = 'md-float'
    this.dom.setAttribute('role', 'listbox')
    this.dom.setAttribute('aria-label', 'Add')
    this.dom.hidden = true
    // The keys stay in the text.
    this.dom.addEventListener('mousedown', (e) => e.preventDefault())
    this.place = this.place.bind(this)
    view.scrollDOM.addEventListener('scroll', this.place, { passive: true })
    addEventListener('resize', this.place)
    document.getElementById('page')?.append(this.dom)
    // Else the key would close the overlay that the file is in.
    this.esc = page.onEscape(() => this.close())
  }

  destroy() {
    this.view.scrollDOM.removeEventListener('scroll', this.place)
    removeEventListener('resize', this.place)
    this.esc.dispose()
    this.dom.remove()
  }

  /** @param {import('/sdk/1/editor.js').view.ViewUpdate} u */
  update(u) {
    if (this.at !== null) {
      this.at = u.changes.mapPos(this.at, -1)
      const query = this.typed(u.state, this.at)
      if (query === null) this.hide()
      else if (query !== this.query) this.show(query, u.state)
    } else if (u.docChanged && u.transactions.some((tr) => tr.isUserEvent('input.type') && !tr.isUserEvent('input.type.compose'))) {
      this.begin(u.state)
    }
    if (this.at !== null && u.geometryChanged) this.place()
  }

  /** What stands between the `/` and the caret, null when that is no name any more. @param {State} state @param {number} at */
  typed({ doc, selection: { main, ranges } }, at) {
    const line = doc.lineAt(at)
    if (!main.empty || ranges.length > 1 || main.head !== line.to || doc.sliceString(at, at + 1) !== '/') return null
    const query = doc.sliceString(at + 1, line.to)
    return LEAD.test(line.text.slice(0, at - line.from + 1)) && NAME.test(query) ? query : null
  }

  /** @param {State} state */
  begin(state) {
    const { main, ranges } = state.selection
    if (!main.empty || ranges.length > 1 || !canType(state)) return
    const line = state.doc.lineAt(main.head)
    if (main.head !== line.to || !LEAD.test(line.text) || line.from < propertiesEnd(state)) return
    if (readLine(state, line).kind !== 'text') return
    this.at = line.to - 1
    this.show('', state)
  }

  /** @param {string} query @param {State} [state] */
  show(query, state = this.view.state) {
    this.query = query
    this.hits = named(query, beginning(state))
    this.now = 0
    if (this.hits.length === 0) {
      const none = document.createElement('p')
      none.textContent = 'Nothing by that name'
      this.dom.replaceChildren(none)
    } else {
      this.dom.replaceChildren(...this.hits.map((thing, n) => {
        const item = document.createElement('div')
        item.id = `${ID}-${n}`
        item.setAttribute('role', 'option')
        item.append(...['sign', 'name', 'hint'].map((what) => {
          const part = document.createElement('span')
          part.className = what
          if (what !== 'name') part.setAttribute('aria-hidden', 'true')
          part.textContent = thing[/** @type {'sign' | 'name' | 'hint'} */ (what)]
          return part
        }))
        item.addEventListener('pointermove', () => n !== this.now && this.go(n, false))
        item.addEventListener('click', () => this.pick(n))
        return item
      }))
      this.mark(true)
    }
    this.dom.hidden = false
    this.place()
  }

  /** @param {boolean} seen it is brought into sight */
  mark(seen) {
    for (const [n, item] of [...this.dom.children].entries()) item.setAttribute('aria-selected', String(n === this.now))
    const item = this.dom.children[this.now]
    if (!seen || !(item instanceof HTMLElement)) return
    const { offsetTop: top, offsetHeight: height } = item
    if (top < this.dom.scrollTop) this.dom.scrollTop = top
    else if (top + height > this.dom.scrollTop + this.dom.clientHeight) this.dom.scrollTop = top + height - this.dom.clientHeight
  }

  /** @param {number} n @param {boolean} seen */
  go(n, seen) {
    this.now = n
    this.mark(seen)
    // The text says which one it is, to who listens to the page.
    this.view.dispatch({ effects: said.of(null) })
  }

  hide() {
    this.at = null
    this.hits = []
    this.dom.hidden = true
  }

  /** @returns {boolean} whether it was open */
  close() {
    if (this.at === null) return false
    this.hide()
    this.view.dispatch({ effects: said.of(null) })
    return true
  }

  /** Below the line, or above it where there is no room; never over it, and lower where neither side has enough. */
  place() {
    this.view.requestMeasure({
      key: this,
      read: (view) => {
        const line = this.at === null ? null : view.coordsAtPos(this.at, 1)
        if (line === null) return null
        // What one does not see takes no keys.
        const { top, bottom } = view.scrollDOM.getBoundingClientRect()
        if (line.bottom <= top || line.top >= Math.min(bottom, innerHeight)) return 'away'
        const { offsetWidth: width, offsetHeight, clientHeight, scrollHeight } = this.dom
        const all = Math.min(HIGH, scrollHeight + offsetHeight - clientHeight)
        const [under, over] = [innerHeight - line.bottom - 12, line.top - 12]
        const below = all <= under || (all > over && under >= over)
        const high = Math.min(all, Math.max(below ? under : over, 60))
        return { left: Math.max(8, Math.min(line.left, innerWidth - width - 8)), top: below ? line.bottom + 4 : line.top - 4 - high, high }
      },
      write: (spot) => {
        if (spot === 'away') return void setTimeout(() => this.close())
        if (spot === null) return
        this.dom.style.left = `${spot.left}px`
        this.dom.style.top = `${spot.top}px`
        this.dom.style.maxHeight = `${spot.high}px`
        this.mark(true)
      },
    })
  }

  /** @param {number} n */
  pick(n) {
    const [{ view, at }, thing] = [this, this.hits[n]]
    if (at === null || thing === undefined) return
    const { state } = view
    if (PROPERTY.includes(thing)) {
      this.hide()
      const changes = { from: at, to: state.selection.main.head }
      view.dispatch({ changes, userEvent: 'input.insert', annotations: isolateHistory.of('full') })
      return begin(view, 'slash')
    }
    const { change, caret } = adding(state, at, state.selection.main.head, thing)
    const table = thing.name === 'Table'
    let anchor = caret
    if (table) {
      const then = state.update({ changes: change, filter: false }).state
      anchor = tableAt(parsedTo(then, change.from + change.insert.length) ?? then, caret)?.rows[0]?.cells[0]?.from ?? caret
    }
    this.hide()
    view.dispatch({
      changes: change,
      selection: { anchor },
      userEvent: table ? 'input.table' : 'input.insert',
      scrollIntoView: true,
      annotations: isolateHistory.of('full'),
    })
  }
}

const insert = ViewPlugin.fromClass(Insert)

/** The size of the text's letters by that of the hint's (`doc.css`), and a bit. */
const SMALLER = 1.2
/**
 * An empty line that has the caret says what one can do there. It lies over the line, and nothing moves. Where the line has spaces it
 * begins behind them, or the caret would stand in it: it has as many of its own, and more, since its letters are smaller.
 * @param {number} spaces
 */
const hintOf = (spaces) => {
  const wide = Math.ceil(spaces * SMALLER)
  return Decoration.line({ class: 'md-hint', ...(wide > 0 ? { attributes: { 'data-spaces': '\u00a0'.repeat(wide) } } : {}) })
}
const hint = ViewPlugin.fromClass(class {
  /** @param {View} view */
  constructor(view) {
    this.decorations = this.on(view)
  }

  /** @param {import('/sdk/1/editor.js').view.ViewUpdate} u */
  update(u) {
    if (u.docChanged || u.selectionSet || u.focusChanged || u.viewportChanged) this.decorations = this.on(u.view)
  }

  /** @param {View} view */
  on({ state, hasFocus, composing }) {
    const { main, ranges } = state.selection
    const line = state.doc.lineAt(main.head)
    const empty = hasFocus && !composing && main.empty && ranges.length === 1 && /^[ \t>]*$/.test(line.text) && canType(state)
    // Not in the properties, nor in code, where a `/` is only that.
    const here = empty && line.from >= propertiesEnd(state) && readLine(state, line).kind === 'blank'
    return here ? Decoration.set(hintOf(countColumn(line.text, state.tabSize)).range(line.from)) : Decoration.none
  }
}, { decorations: (p) => p.decorations })

/** A key does something only while there is something to pick. @param {(menu: Insert) => void} run */
const key = (run) => (/** @type {View} */ view) => {
  const menu = view.plugin(insert)
  if (!menu || menu.at === null || menu.hits.length === 0) return false
  run(menu)
  return true
}
const pick = key((m) => m.pick(m.now))

/** The menu, with its keys, which come before all others. */
export const inserting = [
  Prec.highest(keymap.of([
    { key: 'ArrowDown', run: key((m) => m.go((m.now + 1) % m.hits.length, true)) },
    { key: 'ArrowUp', run: key((m) => m.go((m.now + m.hits.length - 1) % m.hits.length, true)) },
    { key: 'Enter', run: pick },
    { key: 'Tab', run: pick },
    { key: 'Escape', run: (view) => view.plugin(insert)?.close() ?? false },
  ])),
  insert,
  hint,
  EditorView.contentAttributes.of((view) => {
    const menu = view.plugin(insert)
    if (!menu || menu.at === null) return null
    return { 'aria-controls': ID, ...(menu.hits.length > 0 ? { 'aria-activedescendant': `${ID}-${menu.now}` } : {}) }
  }),
  EditorView.domEventHandlers({ blur: (_, view) => void setTimeout(() => view.hasFocus || view.plugin(insert)?.close()) }),
]
