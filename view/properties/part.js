// The properties on the page: the head that folds them, the rows, the place for a new one; or, when their YAML cannot be read, the text as
// it is with the reason. Whatever is done here is a change of the document, which is the only truth: what is shown comes from it, and what
// refuses a change there refuses it here. While a field has the keys the document's caret is at its value, so undo, the find bar and the
// person's notes know where one is.

import * as sdk from '/sdk/1/editor.js'
import { moving } from '../carry.js'
import { beside, follow } from '../follow.js'
import { hidesProperties } from '../live/lines.js'
import { icon } from '../menu.js'
import { marked, noteMarks } from '../notes.js'
import { Broken } from './broken.js'
import { after, idOf, whatBreaks } from './check.js'
import { choose, closeStale, isChoosing } from './choose.js'
import { draft, setDraft } from './draft.js'
import { drag } from './drag.js'
import { button, make } from './fields.js'
import { lastTool, onKey } from './keys.js'
import { forget, moreButton, New, typedName } from './new.js'
import { RowView } from './row.js'
import { hush, lose, stay, tell, toast } from './say.js'
import { around, own, props, setProps, typeOf } from './state.js'
import {
  add, addItems, as, bare, dropItem, isTime, LONGEST, move, only, remove, rename, setList, setValue, textOf, yaml,
} from './yaml.js'

const { isolateHistory, redo, undo } = sdk.commands
const { getSearchQuery, searchPanelOpen } = sdk.search
const { Transaction } = sdk.state

/** @typedef {import('../live/lines.js').View} View */
/** @typedef {import('../live/lines.js').State} State */
/** @typedef {import('./row.js').Piece} Piece */
/** @typedef {import('./state.js').Props} Props */
/** @typedef {import('./yaml.js').Type} Type */
/** @typedef {import('./yaml.js').Change} Change */
/** @typedef {import('/sdk/1/editor.js').view.ViewUpdate} ViewUpdate */
/** @typedef {import('/sdk/1/editor.js').state.TransactionSpec} Spec */
/**
 * A row as somebody sees it: `text` is all that the file has of it. It is the same one while only this page writes to the row, and another
 * one from the moment on that anybody else did. So whoever begins an act keeps the one of then, and `edit` takes no other.
 */
/** @typedef {{ view: RowView, text: string }} Seen */
/**
 * From when a field got the keys until it loses them: what is typed meanwhile is one step back.
 * @typedef {object} Turn
 * @property {RowView | null} view
 * @property {string} quote what the value had around it
 * @property {string | undefined} was the value when it had no quotes
 * @property {boolean} loose there was nothing, so what is typed says what it is
 * @property {boolean} typed the file has something of it
 * @property {string} before all that was behind the name, for Escape
 */
/** @type {Turn} */
const NO_TURN = { view: null, quote: '', was: undefined, loose: false, typed: false, before: '' }

/** What takes letters, with a caret in it. @param {unknown} el */
const isText = (el) => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.selectionStart !== null)

/** A field as high as four lines and a bit is a long one, in pixels. */
const LONG = 96

/** While a button of the mouse is down nothing is drawn anew: the click would be lost with what it is on. */
let down = false
/** @param {() => void} run */
function later(run) {
  setTimeout(() => {
    if (down) addEventListener('pointerup', () => setTimeout(run, 40), { once: true, capture: true })
    else run()
  })
}

/** The one that is on the page. @type {WeakMap<View, Part>} */
const parts = new WeakMap()
/** @param {View} view */
export const partOf = (view) => parts.get(view)

/** Another program wrote to the file. @param {ViewUpdate} u */
const isOuter = (u) => u.transactions.some((tr) => tr.docChanged && tr.annotation(Transaction.addToHistory) === false)

/** @param {string} name */
const taken = (name) => `There is already a “${name}” here`
/** Why a name is none, '' when it can be one. @param {string} name */
const tooLong = (name) => (name.length > LONGEST ? `A name has ${LONGEST} letters at most, and this one ${name.length}` : '')

/** @param {State} state @returns {Pick<Props, 'end' | 'shut' | 'ask' | 'edit' | 'hints' | 'read' | 'text'>} */
const now = (state) => state.field(props)

export class Part {
  /** @param {View} view @param {boolean} fixed nobody types here */
  constructor(view, fixed) {
    this.view = view
    this.fixed = fixed
    this.is = now(view.state)
    /** @type {RowView[]} */
    this.rows = []
    /** @type {New | null} */
    this.new = null
    /** @type {Broken | null} */
    this.broken = null
    this.turn = NO_TURN
    /** What the hands are on, as it was when the press or the key came down, or when a word was begun. @type {Seen | null} */
    this.begun = null
    /** This page wrote what it draws now. */
    this.mine = false
    /** What this draws was written by another program. */
    this.outer = false
    /** The row whose field writes to the file right now. @type {RowView | null} */
    this.typing = null
    /** Ends a drag that is going on. @type {(() => void) | null} */
    this.dragged = null
    this.ends = new AbortController()
    this.dom = make('div', 'md-props')
    this.box = make('section', '', { 'aria-label': 'Properties', tabindex: '-1' })
    this.fold = button('al-ghost', '', () => this.press())
    this.fold.setAttribute('aria-controls', 'md-props-rows')
    this.words = make('span', '')
    this.fold.append(icon('chev'), this.words)
    this.head = make('h2', 'md-props-head', {}, this.fold)
    this.list = make('div', 'md-rows', { id: 'md-props-rows' })
    this.more = fixed ? null : moreButton(() => begin(view, 'add'))
    this.box.append(this.head, this.list, ...(this.more ? [this.more] : []))
    this.dom.append(this.box)
    this.listen()
    parts.set(view, this)
    this.draw(true)
    // A width that changes breaks long texts at other places.
    this.sizes = new ResizeObserver(() => this.fit())
    this.sizes.observe(this.dom)
  }

  destroy() {
    this.dragged?.()
    this.ends.abort()
    this.sizes.disconnect()
    if (parts.get(this.view) === this) parts.delete(this.view)
    // All of them went: a row that is only shown another way has nothing left to say (`finish`).
    lose(this.rows.flatMap((r) => r.drafts()))
    closeStale(this)
    if (this.new === null) return
    this.new.destroy()
    // The file is shown another way now.
    setTimeout(() => {
      // Another part goes on with it.
      if (partOf(this.view)?.new) return
      this.dropName()
      this.stopNew()
    })
  }

  listen() {
    const { dom, fixed, view } = this
    const { signal } = this.ends
    if (fixed) return
    addEventListener('pointerdown', () => { down = true }, { signal, capture: true })
    for (const end of ['pointerup', 'pointercancel']) addEventListener(end, () => { down = false }, { signal, capture: true })
    let [pressed, choosing] = [false, false]
    const begin = (/** @type {Event} */ e) => { this.begun = this.rowOf(/** @type {Element} */ (e.target))?.seen ?? null }
    const act = (/** @type {string} */ way, /** @type {(e: any) => boolean} */ is) =>
      dom.addEventListener(way, (e) => is(e) && begin(e), { signal, capture: true })
    act('pointerdown', () => (pressed = true))
    act('keydown', (e) => !e.isComposing && e.keyCode !== 229 && (pressed = true))
    // Safari says it again for a day whose value is another one, with the calendar open.
    act('focusin', (e) => !down && this.rowOf(e.target) !== this.begun?.view)
    act('compositionstart', () => (choosing = true))
    // A letter is typed into what the field shows, and that is what the file has. A calendar that is open shows what it had.
    act('input', (e) => !choosing && !e.isComposing && isText(e.target))
    // A click that nothing came before is made by a screen reader, or by a voice.
    act('click', () => !pressed)
    dom.addEventListener('click', () => { pressed = false }, { signal })
    dom.addEventListener('compositionend', () => { choosing = false }, { signal })
    dom.addEventListener('focusin', (e) => this.came(/** @type {HTMLElement} */ (e.target)), { signal })
    dom.addEventListener('focusout', (e) => this.left(/** @type {HTMLElement} */ (e.target), e.relatedTarget), { signal })
    dom.addEventListener('keydown', (e) => onKey(this, e), { signal })
    document.addEventListener('selectionchange', () => this.tell(), { signal })
    // The way of Tab is the way of the eye: from the buttons above to these rows, when they are in sight, and only then to the text.
    document.getElementById('tools')?.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || e.shiftKey || e.target !== lastTool() || this.broken !== null) return
      const { top, bottom } = this.fold.getBoundingClientRect()
      const box = view.scrollDOM.getBoundingClientRect()
      if (bottom <= box.top || top >= box.bottom) return
      e.preventDefault()
      this.fold.focus()
    }, { signal })
    // Not every browser says that for a field.
    for (const way of ['select', 'keyup', 'pointerup']) dom.addEventListener(way, () => this.tell(), { signal })
    // Undo and Redo of a menu, the app's or the browser's, are the document's. The field has something of its own to undo.
    dom.addEventListener('beforeinput', (e) => {
      const run = { historyUndo: undo, historyRedo: redo }[e.inputType]
      if (run === undefined) return
      e.preventDefault()
      run(view)
    }, { signal })
    // A file that is dropped here has no place, and the browser would go to it.
    for (const way of /** @type {const} */ (['dragover', 'drop'])) {
      dom.addEventListener(way, (e) => {
        if (!e.dataTransfer?.types.includes('Files')) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'none'
      }, { signal })
    }
    let [open, moved] = [false, false]
    this.list.addEventListener('pointerdown', (e) => {
      const row = this.iconOf(e)
      moved = false
      open = row !== undefined && isChoosing(row)
      if (row !== undefined && e.button === 0) drag(this, row, e, () => { moved = true })
    }, { signal, capture: true })
    this.list.addEventListener('click', (e) => {
      const row = this.iconOf(e)
      if (row !== undefined && !moved && !(open && e.detail > 0)) choose(this, row)
      open = moved = false
    }, { signal })
    this.list.addEventListener('contextmenu', (e) => {
      const row = this.rowOf(/** @type {Element} */ (e.target))
      // In the field that one types in it is the browser's own, with its spelling and its Paste.
      if (row === undefined || e.target === document.activeElement) return
      e.preventDefault()
      choose(this, row)
    }, { signal })
  }

  /** @param {Event} e the row on whose icon it is */
  iconOf(e) {
    const on = e.target instanceof Element ? e.target.closest('[data-part=icon]') : null
    return on === null ? undefined : this.rowOf(on)
  }

  /** @param {Element | null} on */
  rowOf(on) {
    const dom = on?.closest('.md-pr') ?? null
    return dom === null ? undefined : this.rows.find((r) => r.dom === dom)
  }

  hasKeys() {
    return this.dom.contains(document.activeElement)
  }

  // ── What is shown ──

  /** After the document changed, or what is known beside it. @param {boolean} [first] */
  draw(first = false) {
    const { view } = this
    const { state } = view
    const is = this.is = now(state)
    const way = this.fixed ? null : state.field(draft)
    const shut = is.shut && way === null
    const { read } = is
    // Whoever repairs the text sees it as it is until they leave it.
    const broken = read !== null && (read.wrong !== null || (this.broken?.hasKeys() ?? false))
    if (broken && read !== null) this.drawBroken(read)
    else if (this.broken !== null) {
      this.broken.dom.remove()
      this.broken = null
    }
    this.dom.classList.toggle('md-broken', broken)
    this.dom.classList.toggle('md-shut', shut && !broken)
    this.head.hidden = broken
    this.list.hidden = broken || shut
    if (this.more !== null) this.more.hidden = broken || shut || way !== null
    const rows = broken ? [] : read?.rows ?? []
    this.dom.classList.toggle('md-no-rows', rows.length === 0)
    const count = rows.filter((r) => r.type !== 'comment').length
    this.fold.setAttribute('aria-expanded', String(!shut))
    this.fold.title = shut ? 'Show the properties' : 'Fold the properties'
    this.words.textContent = !shut ? 'Properties' : count === 1 ? '1 property' : `${count} properties`
    this.drawRows(rows)
    // Where the rows cannot be read there is no place for another one.
    if (broken && this.new !== null) later(() => {
      if (this.broken === null || this.new === null) return
      this.dropName('These properties cannot be read')
      this.stopNew()
    })
    if (way === null) this.endNew()
    else if (this.new === null) {
      this.new = new New(this)
      this.list.append(this.new.dom)
    }
    this.mark()
    if (!first) this.fit()
  }

  /** @param {import('./yaml.js').Read} read */
  drawBroken(read) {
    if (this.broken === null) {
      this.broken = new Broken(this)
      this.box.append(this.broken.dom)
    }
    this.broken.show(read)
  }

  /** Each row keeps its elements, with the keys in them, wherever it goes. @param {import('./yaml.js').Row[]} rows */
  drawRows(rows) {
    const { is, mine, outer, typing, turn } = this
    const old = this.rows
    const typed = old.map((view) => ({ view, all: view.drafts(), day: view.field?.wrong?.() ?? false }))
    /** @type {Set<RowView>} */
    const taken = new Set()
    const names = new Map(old.filter((r) => r.row.name !== '').map((r) => [r.row.name, r]))
    const same = rows.map((row) => {
      const nameless = (/** @type {RowView} */ r) => r.row.name === '' && !taken.has(r) && r.row.value === row.value
      const view = names.get(row.name) ?? (row.name === '' ? old.find(nameless) : undefined)
      if (view !== undefined) taken.add(view)
      return view
    })
    this.rows = rows.map((row, n) => {
      let view = same[n]
      if (view === undefined) {
        // The person gave it another name, or took one back. When another program did, it is another row: what was meant for the old
        // one is not meant for this.
        const before = outer ? undefined : old[n]
        const has = (/** @type {import('./yaml.js').Row} */ r) => r.key.to > r.key.from
        const was = rows.length === old.length && before !== undefined && !taken.has(before) && has(before.row) === has(row)
        view = was ? /** @type {RowView} */ (before) : new RowView(this, row)
        taken.add(view)
      }
      const asked = is.ask !== null && row.name !== '' && is.ask.name === row.name
      const type = asked ? /** @type {string} */ (is.ask?.type) : typeOf(is, row)
      const text = is.text.slice(row.from, row.to)
      const other = view.seen.text !== text && !mine
      if (other) view.seen = { view, text }
      else view.seen.text = text
      view.show(row, type, asked, is.edit === row.name && row.name !== '', view === typing)
      // What Escape would put back is not what this one has replaced.
      if (other && turn.view === view) this.begin(view)
      return view
    })
    for (const view of old) if (!taken.has(view)) view.dom.remove()
    for (const { view, all, day } of typed) {
      const here = taken.has(view)
      const still = here ? view.drafts() : []
      lose(all.filter((s) => !still.includes(s) && !(here && view.has(s))))
      if (!day || view === typing || (here && view.field?.wrong?.())) continue
      stay('The file changed meanwhile, so the date that you began is not in it')
    }
    let next = this.list.firstChild
    for (const { dom } of this.rows) {
      // One that is moved loses the keys, with a word half typed: the others go around it.
      while (next !== null && next !== dom && dom.contains(document.activeElement)) {
        const { nextSibling } = next
        this.list.append(next)
        next = nextSibling
      }
      if (dom === next) next = next.nextSibling
      else this.list.insertBefore(dom, next)
    }
  }

  endNew() {
    // Of a part that was drawn anew the one before it says so (`destroy`).
    if (this.new === null) return
    this.dropName()
    this.new.destroy()
    this.new.dom.remove()
    this.new = null
  }

  /** The fields of a text are as high as it. All are asked first and then changed, so that the page is laid out once. */
  /** @param {readonly HTMLTextAreaElement[]} [some] */
  fit(some = [...this.dom.querySelectorAll('textarea')]) {
    if (!this.dom.isConnected) return
    const grows = CSS.supports('field-sizing', 'content')
    if (!grows) for (const el of some) el.style.height = 'auto'
    const high = some.map((el) => el.scrollHeight)
    for (const [n, el] of some.entries()) {
      if (!grows) el.style.height = `${high[n]}px`
      el.classList.toggle('md-long', /** @type {number} */ (high[n]) > LONG)
    }
    this.view.requestMeasure()
  }

  /** What is found and what the person's notes are on. A field shows no marks in its words, so all of it has them. */
  mark() {
    const { state } = this.view
    const { end } = this.is
    const { main } = state.selection
    const query = searchPanelOpen(state) ? getSearchQuery(state) : null
    /** @type {{ from: number, to: number }[]} */
    const hits = []
    if (query !== null && query.valid && query.search !== '' && end > 0) {
      const all = query.getCursor(state, 0, end)
      for (let hit = all.next(); !hit.done; hit = all.next()) hits.push(hit.value)
    }
    const at = query !== null && !main.empty && main.to <= end ? main : null
    const notes = noteMarks(state, 0, end)
    let shown = false
    for (const { row, input, name, field } of this.rows) {
      const meets = (/** @type {{ from: number, to: number } | null} */ r, /** @type {number} */ from, /** @type {number} */ to) =>
        r !== null && r.from < to && r.to > from
      const parts = /** @type {const} */ ([[input ?? name, row.key.from, row.key.to], [field?.dom ?? null, row.key.to, row.to]])
      for (const [el, from, to] of parts) {
        if (el === null) continue
        const here = meets(at, from, to)
        shown ||= here
        el.classList.toggle('md-found', here || hits.some((h) => meets(h, from, to)))
        el.classList.toggle('md-found-here', here)
        const looks = new Set(notes.filter((n) => n.from < to && n.to > from).flatMap((n) => n.name.split(' ')))
        for (const look of ['al-note', 'al-writing', 'al-flash']) el.classList.toggle(look, looks.has(look))
      }
    }
    // The dashes, or all that is folded.
    this.dom.classList.toggle('md-hit', at !== null && !shown)
  }

  /** @param {ViewUpdate} u @param {boolean} had whether the keys were here before it */
  after(u, had) {
    const { state, startState: was } = u
    const other = state.field(props) !== was.field(props, false) || state.field(draft) !== was.field(draft, false)
    const outer = this.outer = isOuter(u)
    this.mine = u.transactions.every((tr) => !tr.docChanged || tr.annotation(own))
    if (u.docChanged) {
      // What another program writes is no step of the person's, so Undo still means what is said there.
      if (!outer) hush()
      if (!u.transactions.some((tr) => tr.annotation(own))) this.dragged?.()
    }
    const on = this.rowOf(document.activeElement)
    const place = on === undefined ? -1 : this.rows.indexOf(on)
    const finds = getSearchQuery(state) !== getSearchQuery(was) || searchPanelOpen(state) || searchPanelOpen(was)
    if (other) this.draw()
    else if (finds || marked(was, state)) this.mark()
    this.outer = this.mine = false
    closeStale(this)
    if (u.transactions.some((tr) => tr.annotation(own))) return
    const back = u.transactions.some((tr) => tr.isUserEvent('undo') || tr.isUserEvent('redo'))
    if (back && this.turn.view !== null && this.rows.includes(this.turn.view)) this.begin(this.turn.view)
    // The row with the keys is another one now. Who is still typing types into nothing, and not into what came in its place.
    if (outer && had && !this.hasKeys()) {
      if (place >= 0 && this.rows.length > 0) return this.go(this.rows[Math.min(place, this.rows.length - 1)], 'icon')
      if (this.broken !== null) return this.box.focus({ preventScroll: true })
    }
    if (had && (back || !this.hasKeys())) this.take()
  }

  /** The keys go to where the document's selection is: they were here, and what had them is gone, or something was undone. */
  take() {
    const { state } = this.view
    const { main } = state.selection
    if (this.new !== null) return this.new.input.focus({ preventScroll: true })
    if (main.head > this.is.end || !this.settle()) this.view.focus()
  }

  // ── Where the keys are ──

  /** @param {HTMLElement} on */
  came(on) {
    const view = this.rowOf(on)
    if (view === undefined || on.dataset.part !== 'value') this.turn = NO_TURN
    else if (this.turn.view !== view) this.begin(view)
    this.tell()
  }

  /** @param {RowView} view */
  begin(view) {
    const { row, type, asked } = view
    const was = row.quote === '' && !asked ? row.value : undefined
    const before = this.is.text.slice(row.colon, row.to)
    this.turn = { view, quote: asked ? '' : row.quote, was, loose: type === 'empty', typed: false, before }
  }

  /**
   * The value is what it was when its field got the keys. Undo does that, when it does just that; another program may have written
   * since, and then the last step may be one in another field.
   * @param {RowView} view
   */
  putBack(view) {
    const { state } = this.view
    const { colon, to } = view.row
    const changes = only(this.is.text, { from: colon, to }, this.turn.before)
    // Not through what keeps the text's own typing out of here (`whole`, `drawn.js`): it would leave nothing of it.
    const then = state.update({ changes, filter: false }).newDoc
    /** @type {import('/sdk/1/editor.js').state.Transaction | null} */
    let back = null
    undo({ state, dispatch: (tr) => { back = tr } })
    const step = /** @type {import('/sdk/1/editor.js').state.Transaction | null} */ (back)
    if (step !== null && step.newDoc.eq(then)) this.view.dispatch(step)
    else {
      const why = this.edit(view.seen, () => changes)
      if (why !== '') toast(`${why}, so nothing was done`)
    }
    if (this.rows.includes(view)) this.begin(view)
  }

  /** What is typed and not in the file yet is decided at once, as when the keys leave: written when it can be, else dropped. */
  finish() {
    this.leaveNew()
    for (const view of this.rows.slice()) {
      if (view.input !== null && view.input.value !== view.row.name) this.rename(view.seen, false)
      const listed = view.listed()
      if (listed !== '') this.addTo(view.seen, listed, false)
      if (view.bad !== null) {
        stay(`“${view.bad}” is not a number. The file still has ${view.row.value || 'nothing here'}`)
        view.bad = null
      }
      this.checkDate(view)
    }
  }

  /** A day that there is not does not stay on the page. @param {RowView} view */
  checkDate(view) {
    if (!view.field?.wrong?.()) return
    view.field.put(view.row)
    stay(`That is no date. The file still has ${view.row.value || 'nothing here'}`)
  }

  /** @param {HTMLElement} on @param {EventTarget | null} to */
  left(on, to) {
    // To another window: everything stays, for when they come back.
    if (!document.hasFocus()) return
    this.turn = NO_TURN
    if (on === this.broken?.el) return later(() => this.broken !== null && !this.broken.hasKeys() && this.draw())
    if (on === this.new?.input) {
      const mine = this.new
      return later(() => {
        if (this.new !== mine || partOf(this.view) !== this || mine.dom.contains(document.activeElement)) return
        this.leaveNew()
      })
    }
    const view = this.rowOf(on)
    if (view === undefined) return
    if (on === view.input) this.rename(view.seen, false)
    if (on !== view.input && on instanceof HTMLInputElement && view.kind === 'list' && bare(on.value) !== '') {
      const { value } = on
      const { seen } = view
      on.value = ''
      later(() => this.addTo(seen, value, false))
    }
    if (to instanceof Node && view.dom.contains(to)) return
    later(() => {
      if (!this.rows.includes(view) || view.dom.contains(document.activeElement)) return
      view.sayBad()
      this.checkDate(view)
      if (this.is.edit === view.row.name && this.is.edit !== null) this.note({ edit: null })
      // Only now it looks as what it is.
      else if (view.late) this.draw()
    })
  }

  /** The document is told where the caret of the field is. */
  tell() {
    const on = document.activeElement
    const view = this.dom.contains(on) ? this.rowOf(on) : undefined
    if (on === null || view === undefined || this.typing !== null) return
    const at = view.spot(on)
    const { main, ranges } = this.view.state.selection
    if (ranges.length === 1 && main.anchor === at.anchor && main.head === at.head) return
    this.view.dispatch({ selection: at, annotations: own.of(true) })
  }

  /**
   * Gives the keys to a row, and shows it.
   * @param {RowView | undefined} view @param {Piece} [piece] @param {{ anchor: number, head: number }} [at] in the document
   */
  go(view, piece = 'value', at) {
    const el = view?.at(piece) ?? view?.at('value') ?? view?.at('icon')
    if (view === undefined || !el) return
    el.focus({ preventScroll: true })
    if (at !== undefined) view.select(at)
    else if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.selectionStart !== null)) {
      el.setSelectionRange(el.value.length, el.value.length)
    }
    this.reveal(view.dom, { y: 'nearest', yMargin: 5 })
    this.tell()
  }

  /** @param {number} n @param {Piece} [piece] */
  goTo(n, piece) {
    if (n < this.rows.length) this.go(this.rows[Math.max(0, n)], piece)
    else this.toText()
  }

  /** @param {string} name */
  goToName(name) {
    // It is there.
    forget(this.view)
    this.stopNew()
    this.go(this.rows.find((r) => r.row.name === name))
  }

  /** @param {number} pos @returns {RowView | undefined} the row that has this place, or the one above it */
  at(pos) {
    return this.rows.findLast((r) => r.row.from <= pos)
  }

  /**
   * The text has the keys and its selection is here: they go to the row of it. From the line above the rows and the one below them to the
   * text; to the head when there is no text. False when nothing of it is meant.
   */
  settle() {
    const { main } = this.view.state.selection
    const { end, read, shut } = this.is
    if (end === 0 || main.to > end) return false
    if (this.broken !== null) return this.broken.take(main)
    const view = main.head > 3 && read !== null && main.head < read.close ? this.at(main.head) : undefined
    if (view === undefined || shut) return this.toText() || this.toHead()
    this.go(view, main.head <= view.row.key.to && view.input !== null ? 'name' : 'value', main)
    return true
  }

  /** There is no line below to stand on. Not at once: the key that is just pressed is not meant for the button. */
  toHead() {
    setTimeout(() => {
      const { hasFocus, state } = this.view
      if (hasFocus && state.selection.main.head <= this.is.end && partOf(this.view) === this) this.fold.focus()
    })
    return true
  }

  /**
   * To the text below: its first line, or the one after that when the first is empty.
   * @param {boolean} [make] a line is made when there is none @returns {boolean}
   */
  toText(make = false) {
    const { view } = this
    const { end } = this.is
    const { doc } = view.state
    if (end >= doc.length && end > 0) {
      if (!make) return false
      this.act([{ from: end, to: end, insert: '\n' }], { selection: { anchor: end + 1 } })
    } else {
      const first = doc.lineAt(end === 0 ? 0 : end + 1)
      const line = first.length === 0 && first.number < doc.lines ? doc.line(first.number + 1) : first
      view.dispatch({ selection: { anchor: line.from }, annotations: own.of(true), scrollIntoView: true })
    }
    view.focus()
    return true
  }

  /** @param {Element} el @param {{ y: string, yMargin: number }} how */
  reveal(el, { y, yMargin }) {
    const { scrollDOM } = this.view
    const [box, at] = [scrollDOM.getBoundingClientRect(), el.getBoundingClientRect()]
    const [over, under] = [at.top - box.top - yMargin, at.bottom - box.top - scrollDOM.clientHeight + yMargin]
    const by = y === 'start' ? over : y === 'end' ? under : y === 'center' ? (over + under) / 2
      : over < 0 || at.height > scrollDOM.clientHeight ? over : Math.max(0, under)
    if (Math.abs(by) >= 1) scrollDOM.scrollTop += by
  }

  // ── What is done ──

  /**
   * One act: one step back. False when the document refused it.
   * @param {readonly Change[]} changes @param {Spec} [more]
   */
  act(changes, more = {}) {
    const { doc } = this.view.state
    this.view.dispatch({ changes, userEvent: 'input.property', annotations: [own.of(true), isolateHistory.of('full')], ...more })
    return changes.length === 0 || this.view.state.doc !== doc
  }

  /** Whether this is what the page shows, drawn from the text of now. */
  isNow() {
    return partOf(this.view) === this && now(this.view.state).text === this.is.text
  }

  /** What an act of the hands on this row began with. One that began nowhere here is no act. @param {RowView} view @returns {Seen} */
  begunOf = (view) => (this.begun?.view === view ? this.begun : { view, text: '' })

  /** Whether a row is on the page still, and says what it said. @param {Seen} seen */
  holds = (seen) => partOf(this.view) === this && this.rows.includes(seen.view) && seen.view.seen === seen

  /**
   * The one way to a row in the file. The act says what it began with, and the row has to be that one in the text of now: `drawRows` knows
   * after each change which one it is. One that is gone or says something else gets nothing, and nor does one whose change would make
   * another property say something else. The answer is '' when it was written, or was there already, else the reason why not.
   * @param {Seen} seen @param {(text: string, row: import('./yaml.js').Row, read: import('./yaml.js').Read) => readonly Change[]} make
   * @param {Spec | ((changes: readonly Change[]) => Spec)} [more] @param {readonly string[]} [names] other names that it is about
   */
  edit(seen, make, more = {}, names = []) {
    const { view } = seen
    const { read: had, text } = this.is
    const { row } = view
    if (had === null || !this.isNow() || !this.holds(seen) || text.slice(row.from, row.to) !== seen.text) {
      return `“${view.label()}” changed in the file meanwhile`
    }
    const changes = make(text, row, had)
    if (changes.length === 0) return ''
    const why = this.breaks(changes, [idOf(text, row), ...names])
    if (why !== '') return why
    return this.act(changes, typeof more === 'function' ? more(changes) : more) ? '' : 'The file cannot be changed here'
  }

  /** What other property would not stay what it is; '' when all do. @param {readonly Change[]} changes @param {string[]} mine */
  breaks(changes, mine) {
    const { read: had, text } = this.is
    if (had === null) return ''
    const other = whatBreaks(text, after(text, changes), new Set(mine), had)
    if (other === null) return ''
    const what = other.trim().split('\n', 1)[0]
    return what ? `“${what}” would not mean the same any more` : 'The properties could not be read any more'
  }

  /** An act that was not done: the field shows what the file has, and the reason is said. @param {Seen} seen @param {string} why */
  refuse({ view }, why) {
    if (this.rows.includes(view)) view.field?.put(view.row)
    toast(`${why}, so nothing was done`)
  }

  /** What is no part of the file. @param {Parameters<typeof setProps.of>[0]} now */
  note(now) {
    this.view.dispatch({ effects: setProps.of(now), annotations: own.of(true) })
  }

  /** What is typed: all of one turn is one step back. @param {Seen} seen @param {string} now @param {string} typed */
  write(seen, now, typed) {
    const { view } = seen
    const { doc } = this.view.state
    if (this.turn.view !== view && this.rows.includes(view)) this.begin(view)
    const more = this.turn.typed
    this.typing = view
    const why = this.edit(seen, (text, row) => setValue(text, row, now), (changes) => {
      const last = /** @type {Change} */ (changes.at(-1))
      return {
        selection: { anchor: last.from + last.insert.length },
        effects: view.asked ? setProps.of({ ask: null }) : [],
        // The second joins the first, however long somebody thinks between them.
        userEvent: more ? 'input.type.compose' : 'input.type',
        annotations: [own.of(true), ...(more ? [] : [isolateHistory.of('before')])],
      }
    })
    this.typing = null
    if (why !== '') {
      if (this.rows.includes(view)) view.field?.put(view.row)
      if (typed === '') toast(`${why}, so nothing was done`)
      else lose([typed], why)
    } else if (this.view.state.doc !== doc) this.turn = { ...this.turn, typed: true }
    this.tell()
  }

  /** @param {Seen} seen @param {string} now */
  set(seen, now) {
    const why = this.edit(seen, (text, row) => setValue(text, row, now), { effects: setProps.of({ ask: null }) })
    if (why !== '') this.refuse(seen, why)
  }

  press() {
    const shut = !this.is.shut
    this.note({ shut })
    this.view.state.facet(around)?.folded(shut)
  }

  /** @param {Seen} seen @param {Type} type */
  turnTo(seen, type) {
    const { view } = seen
    const { bad, row } = view
    const value = as(row, type)
    if (bad !== null && this.holds(seen)) {
      view.bad = null
      lose([bad], 'It was no number')
    }
    if (value === undefined && this.holds(seen)) {
      this.note({ ask: { name: row.name, type, was: textOf(row) }, edit: null })
      return this.go(view)
    }
    const why = this.edit(seen, (text, at) => {
      const now = as(at, type) ?? ''
      return Array.isArray(now) ? setList(text, at, now) : setValue(text, at, now)
    }, { effects: setProps.of({ ask: null, edit: null, hint: [row.name, type] }) })
    if (why !== '') return this.refuse(seen, why)
    this.go(view)
    if (type === 'date' && isTime(row.value)) toast(`The time, ${row.value.slice(11)}, is gone from the file`, this.view)
  }

  /** The value stays as it is, and so does its type. @param {RowView} view */
  keep(view) {
    view.bad = null
    this.note({ ask: null })
    this.go(view)
  }

  /** @param {Seen} seen @param {string} typed what is no number */
  makeText(seen, typed) {
    const { view } = seen
    view.bad = null
    const why = this.edit(seen, (text, row) => setValue(text, row, yaml(typed)))
    if (why !== '') {
      lose([typed], why)
      if (this.rows.includes(view)) view.field?.put(view.row)
    }
    this.go(this.rows.includes(view) ? view : undefined)
  }

  /**
   * What is typed becomes values of the list; one that is there already only shows itself.
   * @param {Seen} seen @param {string} typed @param {boolean} here the person is there still: what cannot be written stays in the field
   */
  addTo(seen, typed, here) {
    const { view } = seen
    const { row, field } = view
    const el = this.holds(seen) ? /** @type {HTMLInputElement | undefined} */ (field?.el) : undefined
    if (el) el.value = ''
    const have = row.items.map((i) => i.value)
    const all = [...new Set(typed.split(',').map((s) => (row.name === 'tags' ? bare(s).replace(/^#/, '') : bare(s))).filter(Boolean))]
    const fresh = all.filter((v) => !have.includes(v))
    const why = fresh.length === 0 && el ? '' : this.edit(seen, (text, at) => addItems(text, at, fresh))
    if (why !== '') {
      if (!here || !el) return lose([typed], why)
      el.value = typed
      toast(`${why}, so nothing was done`)
    }
    this.tell()
    const again = all.find((v) => have.includes(v))
    if (again === undefined) return
    const chip = field?.dom.querySelectorAll('.al-chip')[have.indexOf(again)]
    chip?.classList.add('md-again')
    setTimeout(() => chip?.classList.remove('md-again'), 900)
    tell(`${again} is there already`)
  }

  /** @param {Seen} seen @param {number} n */
  dropFrom(seen, n) {
    const { view } = seen
    const gone = view.row.items[n]?.value
    const why = this.edit(seen, (text, row) => dropItem(text, row, n))
    if (why !== '') return this.refuse(seen, why)
    tell(`${gone} removed`)
    this.go(view)
  }

  /**
   * The name that was typed. False when another one has it: then the person decides, or, when they are elsewhere already, it stays.
   * @param {Seen} seen @param {boolean} here
   */
  rename(seen, here) {
    const { view } = seen
    const { input, row } = view
    // One that is gone has said so (`drawRows`).
    if (input === null || !this.rows.includes(view) || partOf(this.view) !== this) return true
    const name = bare(input.value)
    if (name === '' || name === row.name) {
      view.putBack()
      return true
    }
    const long = tooLong(name)
    if (long !== '' || this.rows.some((r) => r !== view && r.row.name === name)) {
      if (!here) {
        view.putBack()
        lose([name], long || `${taken(name)} and the name stays “${row.name}”`)
      } else if (long === '') view.sayTaken(name)
      else toast(long)
      return false
    }
    const { ask, hints } = this.is
    const type = hints.get(row.name) ?? (row.type === 'empty' && view.type !== 'empty' ? /** @type {Type} */ (view.type) : undefined)
    const effects = setProps.of({ ...(ask?.name === row.name ? { ask: { ...ask, name } } : {}), ...(type ? { hint: [name, type] } : {}) })
    const why = this.edit(seen, (text, at) => rename(text, at, name), { effects }, [name])
    if (why !== '') {
      view.putBack()
      lose([name], why)
    }
    return true
  }

  /** @param {Seen} seen @param {number} to the row it goes before @param {Piece | null} piece what of it gets the keys */
  moveTo(seen, to, piece) {
    const { view } = seen
    const from = this.rows.indexOf(view)
    if (from >= 0 && (to < 0 || to > this.rows.length || to === from || to === from + 1)) return
    const had = this.hasKeys()
    const { from: start, to: end } = view.row
    const at = this.rows[to]?.row.from ?? (this.rows.at(-1)?.row.to ?? 0) + 1
    const now = to < from ? at : at - (end + 1 - start)
    // The person's notes on it go along.
    const goes = moving.of({ kind: 'property', was: { from: start, to: end }, now: { from: now, to: now + end - start } })
    const more = { annotations: [own.of(true), isolateHistory.of('full'), goes] }
    const why = this.edit(seen, (text, _, read) => move(text, read, from, to), more)
    if (why !== '') return this.refuse(seen, why)
    if (piece !== null || had) this.go(view, piece ?? 'icon')
    tell(`${view.label()}: now ${this.rows.indexOf(view) + 1} of ${this.rows.length}`)
  }

  /** @param {Seen} seen */
  remove(seen) {
    const { view } = seen
    const page = this.view
    const last = this.rows.length === 1
    if (last && this.holds(seen)) page.focus()
    const [n, label] = [this.rows.indexOf(view), view.label()]
    const why = this.edit(seen, (text, _, read) => remove(text, read, n, page.state.doc.length > this.is.end))
    if (why !== '') return this.refuse(seen, why)
    // The last one took the part with it.
    if (last) page.dispatch({ selection: { anchor: 0 }, annotations: own.of(true), scrollIntoView: true })
    else this.go(this.rows[Math.min(n, this.rows.length - 1)], 'name')
    toast(view.row.type === 'comment' ? 'Deleted the comment' : `Deleted “${label}”`, page)
  }

  /** The address opens as the document's links do. @param {RowView} view @param {MouseEvent | KeyboardEvent} e */
  follow({ row, meaning, field }, e) {
    if (meaning === null || !field) return
    const { left, bottom } = field.dom.getBoundingClientRect()
    follow(this.view, meaning, { left, bottom }, beside(e), { ...row.at, text: row.value, bare: true })
  }

  /** The address is typed in. @param {RowView} view */
  change(view) {
    this.note({ edit: view.row.name })
    this.go(view)
    const { activeElement } = document
    if (activeElement instanceof HTMLTextAreaElement) activeElement.select()
  }

  /** @param {{ row: import('./yaml.js').Row }} view */
  toSource(view) {
    // What is typed here and there comes first, since it moves the lines below it.
    this.finish()
    const { row } = view
    this.view.state.facet(around)?.source(row.from, row.to)
  }

  // ── A new one ──

  beginNew() {
    begin(this.view, 'add')
  }

  way() {
    return this.view.state.field(draft)
  }

  /**
   * The new row has a name, and only now is it in the file. The answer is '', or the reason why not.
   * @param {string} name @param {boolean} go
   */
  add(name, go) {
    const { view, is } = this
    const way = view.state.field(draft)
    // Another program wrote over the place that it was begun at.
    if (!this.isNow() || way === null) return 'The file changed meanwhile'
    if (this.rows.some((r) => r.row.name === name)) return taken(name)
    // What cannot be read has no end to put it at, and what begins with dashes and is not shown may be some: a second block would hide it.
    const hidden = is.read === null ? way !== 'dash' && hidesProperties(view.state.doc) : is.read.wrong !== null
    if (hidden) return 'The properties here cannot be read'
    if (tooLong(name) !== '') return tooLong(name)
    const { changes, caret } = add(is.read, name, way === 'dash')
    const why = this.breaks(changes, [name])
    if (why !== '') return why
    const typed = typedName(view)
    // It is in the file now, and not lost with its row.
    forget(view)
    if (!this.act(changes, { selection: { anchor: caret }, effects: setDraft.of(null) })) {
      this.new?.keep(typed)
      return 'The file cannot be changed here'
    }
    // The part may be another one now: it stands for other lines.
    const now = partOf(view)
    if (go) now?.go(now.rows.at(-1))
    return ''
  }

  /** The same for who is there still: the name stays in its field when it cannot be. @param {string} name @param {boolean} [go] */
  addNew(name, go = true) {
    const why = this.add(name, go)
    if (why === taken(name)) this.new?.sayTaken(name)
    else if (why !== '') toast(why)
    return why === ''
  }

  /** Who leaves the new row leaves its name in the file, or hears why it is not there. */
  leaveNew() {
    if (this.new === null) return
    const why = this.new.value === '' ? '' : this.add(this.new.value, false)
    this.dropName(why || undefined)
    this.stopNew()
  }

  /** What was typed for a new one, and is not in the file. @param {string} [why] */
  dropName(why) {
    lose([typedName(this.view)], why)
    forget(this.view)
  }

  /** Nothing new after all. */
  stopNew() {
    if (this.new !== null) this.view.dispatch({ effects: setDraft.of(null), annotations: own.of(true) })
  }
}

/** Whether the file has properties already; null when no other can be begun, since they cannot be read. @param {State} state */
export function beginning(state) {
  const { read } = state.field(props)
  return (read === null ? hidesProperties(state.doc) : read.wrong !== null) ? null : read !== null
}

/** The row for a new property comes, and gets the keys. @param {View} view @param {import('./draft.js').Way} way */
export function begin(view, way) {
  view.dispatch({ effects: [setDraft.of(way), setProps.of({ shut: false })], annotations: own.of(true) })
  focusNew(view)
}

/** @param {View} view */
export function focusNew(view) {
  const part = partOf(view)
  if (!part?.new) return
  part.new.input.focus({ preventScroll: true })
  part.reveal(part.new.dom, { y: 'nearest', yMargin: 5 })
}
