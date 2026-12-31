// The cell that is typed in. It has a small editor of its own that holds just the characters that the file has there. The document is the
// only truth: a change goes into the document first, and the cell takes it when the document did, so what refuses a change there refuses
// it here. The cell keeps no history either: undo is the document's.
//
// The document's selection says where one is. While it is in a cell and the text has the keys, that cell is open and gets them; what is
// selected in the cell is selected in the document. So whatever goes to a place in the text (undo, the find bar, a line to go to) gets
// into cells by itself.

import * as sdk from '/sdk/1/editor.js'
import { moving } from '../carry.js'
import { followAt, mac } from '../follow.js'
import { formatted } from '../format.js'
import { formatKeys, wraps } from '../keys.js'
import { foldKeys } from '../live/headings.js'
import { refs } from '../live/refs.js'
import { marked, noteMarks } from '../notes.js'
import { pairs } from '../pairs.js'
import { pastingIn } from '../paste.js'
import { giveUp } from '../saving.js'
import { heard } from '../there.js'
import { drawAgain, drawCell, tdOf } from './drawn.js'
import { addRow, around, cellAfter, endOf, fromSource, mended } from './edits.js'
import { canType, chosen, foundAt, fromCell, heldIn, kept, placeAt, tableOf, tables } from './found.js'
import { handlesOf, onHandle } from './handles.js'
import { isRule, made } from './made.js'
import { byHand, picked } from './picked.js'

const { Annotation, ChangeSet, EditorState, Prec, StateEffect, Transaction } = sdk.state
const { Decoration, Direction, EditorView, MatchDecorator, ViewPlugin, WidgetType, keymap } = sdk.view
const { cursorDocEnd, cursorDocStart, cursorPageDown, cursorPageUp, isolateHistory, redo, selectAll, standardKeymap, undo, undoSelection,
  redoSelection } = sdk.commands
const { closeSearchPanel, findNext, findPrevious, getSearchQuery, gotoLine, openSearchPanel, searchPanelOpen } = sdk.search
const { syntaxTree } = sdk.language

/** @typedef {import('../live/lines.js').View} View */
/** @typedef {import('../live/lines.js').State} State */
/** @typedef {import('./edits.js').Change} Change */
/** @typedef {import('./found.js').Found} Found */
/** @typedef {import('./found.js').Place} Place */
/** @typedef {import('/sdk/1/editor.js').view.ViewUpdate} ViewUpdate */
/** Where the caret goes: a place on the screen, an end of the text, places in the document; all of the text is selected without it. */
/** @typedef {{ x: number, y: number } | 'start' | 'end' | { anchor: number, head: number } | undefined} Where */
/**
 * The cell that is typed in.
 * @typedef {object} Open
 * @property {View} ed
 * @property {HTMLTableCellElement} td
 * @property {number} r
 * @property {number} c
 * @property {number} from where its text is in the document, with the spaces that somebody types at its ends
 * @property {number} to
 * @property {boolean} missing its row is too short to have it: it comes with the first character
 * @property {boolean} gone somebody else took it away
 */

/** The cell takes over what the document has already. */
const fromDoc = Annotation.define()

// ── Its editor ──

/** What a cell cannot hold is written the way Markdown has it. */
const fits = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.annotation(fromDoc)) return tr
  const changes = mended(tr.newDoc.toString())
  if (changes.length === 0) return tr
  const { doc } = tr.startState
  if (tr.isUserEvent('delete') && ChangeSet.of(changes, tr.newDoc.length).apply(tr.newDoc).eq(doc)) {
    // One of the two `\\` right before a pipe: the other one would take the pipe, and got its `\` back. They are one sign, and go as one.
    let at = -1
    tr.changes.iterChangedRanges((from) => { at = from })
    const pair = [...doc.toString().matchAll(/\\[^]/g)].find(({ 0: all, index }) => all === '\\\\' && index <= at && at < index + 2)
    if (pair !== undefined) {
      return { changes: { from: pair.index, to: pair.index + 2 }, selection: { anchor: pair.index }, userEvent: 'delete' }
    }
  }
  return [tr, { changes, sequential: true }]
})

/** `\|` and `<br>` in a cell, as what they stand for. */
class Sign extends WidgetType {
  /** @param {boolean} pipe */
  constructor(pipe) {
    super()
    this.pipe = pipe
  }

  /** @param {Sign} other @override */
  eq(other) {
    return this.pipe === other.pipe
  }

  /** @override */
  toDOM() {
    const out = document.createElement('span')
    out.append(this.pipe ? '|' : document.createElement('br'))
    return out
  }
}
const signs = new MatchDecorator({
  // Two `\` are one of their own, and what comes after them is not theirs.
  regexp: /\\\\|\\\||<br[ \t]*\/?>/gi,
  decorate: (add, from, to, [all]) => { if (all !== '\\\\') add(from, to, Decoration.replace({ widget: new Sign(all === '\\|') })) },
})
/** The caret goes over them in one step, and they are deleted as one. */
const looks = ViewPlugin.define((view) => ({
  marks: signs.createDeco(view),
  update(u) {
    this.marks = signs.updateDeco(u, this.marks)
  },
}), {
  decorations: (p) => p.marks,
  provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.marks ?? Decoration.none),
})

/** The person's notes on what is in the cell are others now. */
const noted = StateEffect.define()
/** They are marked in it as in the text. Where they are the document knows. @param {Cells} all */
const notesHere = (all) => ViewPlugin.define((ed) => ({
  marks: all.notesOf(ed),
  update() {
    this.marks = all.notesOf(ed)
  },
}), { decorations: (p) => p.marks })

/** With nothing selected there is nothing to copy: the editor would take all of the cell for a line. */
const onlyChosen = EditorView.domEventHandlers({
  copy: (_, ed) => ed.state.selection.main.empty,
  cut: (_, ed) => ed.state.selection.main.empty,
})

/** @param {View} view the document's */
const undone = (view) => giveUp(view) || undo(view)

/** Undo and Redo of a menu, the app's or the browser's, come without a key. They are the document's too. @param {View} view */
const ofMenu = (view) => EditorView.domEventHandlers({
  beforeinput(e) {
    const run = { historyUndo: undone, historyRedo: redo }[e.inputType]
    if (run === undefined) return false
    // The browser has something of its own to undo in the cell, which is not what the document did.
    e.preventDefault()
    run(view)
    return true
  },
})

/** A cell that one gets into is asked to be seen so. */
const NEAREST = { y: 'nearest', yMargin: 5 }

/** Where the text of a cell is, or where it would come. @param {State} state @param {Found} found @param {{ r: number, c: number }} at */
function placeOf(state, found, { r, c }) {
  const row = tableOf(state, found).rows[r]
  const at = row === undefined ? found.from : endOf(row)
  return row?.cells[c] ?? { from: at, to: at }
}

class Cells {
  /** @param {View} view */
  constructor(view) {
    this.view = view
    /** @type {Open | null} */
    this.now = null
    /** The cell had the keys before the page was drawn anew: without its table it has none any more. */
    this.had = false
    this.over = false
    /** A hit that is no cell's, and the caret that took its place: from there the search would find it again. */
    /** @type {{ hit: State['selection'], now: State['selection'], doc: State['doc'] } | null} */
    this.passed = null
    this.quiet = false
    this.settle = this.settle.bind(this)
    // The keys may have come before the tables did.
    queueMicrotask(this.settle)
  }

  // ── The document changed ──

  /** Before the page is drawn, so that the table knows which of its cells to leave alone. @param {ViewUpdate} u */
  update(u) {
    const on = this.now
    if (on === null) return
    this.had = on.ed.hasFocus
    for (const tr of u.transactions) {
      const place = tr.annotation(fromCell)
      // A change that was refused on its way moved nothing.
      if (!place || (!tr.docChanged && (place.from !== on.from || place.to !== on.to))) continue
      Object.assign(on, place, { missing: on.missing && place.from === place.to && !tr.docChanged })
    }
    if (u.docChanged && !u.transactions.some((tr) => tr.annotation(fromCell))) this.find(on, u)
    else if (u.state.field(tables) !== u.startState.field(tables) && foundAt(u.state, on.from) === null) on.gone = true
  }

  /** Where the cell is after somebody else's change, or an undo. @param {Open} on @param {ViewUpdate} u */
  find(on, { startState, state, changes }) {
    const was = foundAt(startState, on.from)
    const old = was && tableOf(startState, was)
    const [from, to] = [changes.mapPos(on.from, 1), changes.mapPos(on.to, -1)]
    if (was === null || old === null) return void (on.gone = true)
    const touched = changes.touchesRange(on.from, on.to) !== false
    const here = placeAt(state, from)
    // It may be written anew with what is around it. The table is the one at that place now, or the next one that has the cell.
    const [a, b] = [changes.mapPos(was.from, -1), changes.mapPos(was.to, 1)]
    /** @type {{ table: import('./edits.js').Table, r: number, c: number } | null} */
    let place = null
    const others = state.field(tables).list.filter((f) => f !== here?.found && f.from <= b && f.to >= a)
    for (const found of [...(here === null ? [] : [here.found]), ...others]) {
      const table = tableOf(state, found)
      const at = cellAfter(old, on.r, on.c, table, found === here?.found ? here : null, touched)
      if (at === null) continue
      place = { table, r: at.r, c: at.c }
      break
    }
    if (place === null) return void (on.gone = true)
    const { r, c } = place
    const row = place.table.rows[r]
    const cell = row?.cells[c]
    if (row === undefined || c >= place.table.width) return void (on.gone = true)
    Object.assign(on, { r, c, missing: cell === undefined })
    if (cell === undefined) on.from = on.to = endOf(row)
    // Spaces that somebody typed at its end are not the text's to who reads the table.
    else if (!touched && here?.r === r && here.c === c && place.table.from === here.found.from) Object.assign(on, { from, to })
    else {
      const { head } = state.selection.main
      Object.assign(on, { from: cell.from, to: head > cell.to && head <= cell.end ? head : cell.to })
    }
  }

  /** After the page is drawn. @param {ViewUpdate} u */
  after(u) {
    if (this.quiet) return
    const { state } = u
    const own = u.transactions.some((tr) => tr.annotation(fromCell))
    const other = (u.docChanged || u.selectionSet) && !own
    const chose = u.transactions.some((tr) => tr.selection)
    const on = this.now
    if (on !== null && !own) {
      const { had } = this
      if (!canType(state)) this.close(had)
      else if (chose) {
        const to = chosen(state)
        const { anchor, head } = state.selection.main
        if (to === null) this.close(had)
        else if (!on.gone && to.found === foundAt(state, on.from) && to.r === on.r && (to.c === on.c || on.missing)) {
          this.take({ anchor, head })
        } else if (had) this.open(to.found, to.r, to.c, { anchor, head })
        else this.close(false)
      } else if (on.gone) this.leave(on, had)
      else if (u.docChanged) {
        this.take()
        this.tell()
      }
    } else if (on === null && (other || state.field(tables) !== u.startState.field(tables, false))) this.settle()
    const was = u.startState
    const notes = marked(was, state)
    // What one types here comes into the cell a moment later, and the notes with it.
    if (notes && !own) this.now?.ed.dispatch({ effects: noted.of(null) })
    // Who selects with the mouse sees it already.
    const hand = u.transactions.some((tr) => tr.annotation(byHand))
    const query = getSearchQuery(state) !== getSearchQuery(was) || searchPanelOpen(state) !== searchPanelOpen(was)
      || (searchPanelOpen(state) && (u.docChanged || (u.selectionSet && !hand)))
    const links = state.field(refs, false) !== was.field(refs, false) || syntaxTree(state) !== syntaxTree(was)
      || u.transactions.some((tr) => tr.effects.some((e) => e.is(heard)))
    if (query || links || notes) drawAgain(this.view)
    this.view.plugin(picked)?.stay()
  }

  /** The marks of the notes in the open cell, by the places in it. @param {View} ed */
  notesOf(ed) {
    const on = this.now
    if (on?.ed !== ed) return Decoration.none
    const marks = noteMarks(this.view.state, on.from, Math.min(on.to, on.from + ed.state.doc.length))
    return Decoration.set(marks.map((m) => Decoration.mark({ class: m.name }).range(m.from - on.from, m.to - on.from)), true)
  }

  /** The text has the keys, and its selection is in a cell: the keys are the cell's. */
  settle() {
    const { view } = this
    if (this.over || !view.hasFocus || !canType(view.state)) return
    const held = heldIn(view.state)
    if (held !== null) {
      const { selection: hit, doc } = view.state
      view.dispatch({ selection: held })
      this.passed = { hit, now: view.state.selection, doc }
      return
    }
    const [to, { main }, on] = [chosen(view.state), view.state.selection, this.now]
    // One that its row does not have yet cannot be told from the one before it.
    if (on !== null && !on.gone && main.empty && main.head === on.from && view.contentDOM.contains(on.td)) this.select(main)
    else if (to !== null) this.open(to.found, to.r, to.c, main)
  }

  /** The next hit, or the one before, from the last one on, also when that is not what is selected. @param {(view: View) => boolean} find */
  search(find) {
    const { view, passed } = this
    if (passed !== null && passed.doc === view.state.doc && passed.now.eq(view.state.selection)) {
      this.quiet = true
      view.dispatch({ selection: passed.hit })
      this.quiet = false
    }
    return find(view)
  }

  /** The cell takes what the document has. @param {{ anchor: number, head: number }} [select] places in the document */
  take(select) {
    const on = this.now
    if (on === null) return
    const [was, now] = [on.ed.state.doc.toString(), this.view.state.sliceDoc(on.from, on.to)]
    const most = Math.min(was.length, now.length)
    let a = 0
    while (a < most && was[a] === now[a]) a++
    let z = 0
    while (z < most - a && was.at(-1 - z) === now.at(-1 - z)) z++
    const changes = was === now ? [] : [{ from: a, to: was.length - z, insert: now.slice(a, now.length - z) }]
    const at = (/** @type {number} */ pos) => Math.max(0, Math.min(now.length, pos - on.from))
    if (changes.length === 0 && select === undefined) return
    const selection = select && { anchor: at(select.anchor), head: at(select.head) }
    on.ed.dispatch({ changes, ...(selection ? { selection, scrollIntoView: true } : {}), annotations: fromDoc.of(true) })
    this.view.requestMeasure()
  }

  /** The document is told where the cell's caret is. */
  tell() {
    const on = this.now
    if (on === null) return
    const { anchor, head } = on.ed.state.selection.main
    const [a, b, { main }] = [on.from + anchor, on.from + head, this.view.state.selection]
    if (main.anchor === a && main.head === b) return
    this.view.dispatch({ selection: { anchor: a, head: b }, annotations: fromCell.of({ from: on.from, to: on.to }) })
  }

  // ── Typing ──

  /**
   * What happens in the cell happens in the document first.
   * @param {readonly import('/sdk/1/editor.js').state.Transaction[]} trs @param {View} ed
   */
  send(trs, ed) {
    const [on, { view }] = [this.now, this]
    const last = trs.at(-1)
    if (last === undefined) return
    const [typed, moved] = [trs.some((tr) => tr.docChanged), trs.some((tr) => tr.selection)]
    if (on?.ed !== ed || trs.some((tr) => tr.annotation(fromDoc)) || !(typed || moved)) return ed.update(trs)
    if (typed && !canType(view.state)) return
    const text = last.newDoc.toString()
    const { anchor, head } = last.newSelection.main
    /** @type {Change[]} */
    const changes = []
    let { from } = on
    if (typed) {
      const place = placeAt(view.state, on.from)
      const row = place?.table.rows[on.r]
      if (!place || !row) return
      const more = around(place.table, on.r, on.c, text, on.to)
      if (more.start !== '') changes.push({ from: row.from, to: row.from, insert: more.start })
      if (more.before !== '') changes.push({ from: on.from, to: on.from, insert: more.before })
      const all = trs.slice(1).reduce((done, tr) => done.compose(tr.changes), /** @type {any} */ (trs[0]).changes)
      all.iterChanges((/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ _c, /** @type {number} */ _d,
        /** @type {string} */ insert) => changes.push({ from: on.from + a, to: on.from + b, insert: insert.toString() }))
      if (more.after !== '') changes.push({ from: on.to, to: on.to, insert: more.after })
      from += more.start.length + more.before.length
    }
    const event = trs.map((tr) => tr.annotation(Transaction.userEvent)).find(Boolean)
    const look = trs.map((tr) => tr.annotation(formatted)).find(Boolean)
    const alone = trs.map((tr) => tr.annotation(isolateHistory)).find(Boolean)
    view.dispatch({
      changes,
      selection: { anchor: from + anchor, head: from + head },
      annotations: [fromCell.of({ from, to: from + text.length }), ...(look ? [formatted.of(look)] : []),
        ...(alone ? [isolateHistory.of(alone)] : [])],
      ...(event && typed ? { userEvent: event } : {}),
    })
    if (this.now !== on) return
    // The document may have refused it, and then the cell does too.
    if (view.state.sliceDoc(on.from, on.to) === text) ed.update(trs)
    else this.tell()
    view.requestMeasure()
  }

  // ── In and out ──

  /**
   * Opens a cell and gives it the keys. False when there is none.
   * @param {Found | null} found @param {number} r @param {number} c @param {Where} [where] @param {MouseEvent} [press] goes on in the cell
   */
  open(found, r, c, where, press) {
    const { view } = this
    if (found === null || !canType(view.state)) return false
    const table = tableOf(view.state, found)
    const row = table.rows[r]
    if (row === undefined || c < 0 || c >= table.width) return false
    const cell = row.cells[c]
    const place = cell ?? { from: endOf(row), to: endOf(row), end: endOf(row) }
    let { to } = place
    // Undone up to a space at the end of the text.
    if (typeof where === 'object' && 'head' in where) to = Math.max(to, Math.min(Math.max(where.anchor, where.head), place.end))
    // Far away it is not on the page yet.
    if (tdOf(view, found.from, r, c) === null) view.dispatch({ effects: EditorView.scrollIntoView(place.from) })
    const td = tdOf(view, found.from, r, c)
    if (td === null) return false
    if (this.now?.td !== td || this.now.gone) {
      const was = this.now
      const name = fromSource(table.rows[0]?.cells[c]?.text ?? '').trim() || `Column ${c + 1}`
      const ed = this.editor(view.state.sliceDoc(place.from, to), r > 0 ? `${name}, row ${r}` : name)
      this.now = { ed, td, r, c, from: place.from, to, missing: cell === undefined, gone: false }
      td.replaceChildren(ed.dom)
      td.classList.add('md-on')
      ed.dispatch({ effects: noted.of(null) })
      ed.focus()
      // Of a cell that is gone the element may be this one's now.
      if (was?.td === td) was.ed.destroy()
      else if (was !== null) this.drop(was)
    }
    this.select(where, press)
    if (this.now) reveal(view, this.now.td, NEAREST)
    return true
  }

  /** @param {Where} where @param {MouseEvent} [press] */
  select(where, press) {
    const on = this.now
    if (on === null) return
    const { ed } = on
    const { length } = ed.state.doc
    const at = (/** @type {number} */ pos) => Math.max(0, Math.min(length, pos - on.from))
    const [anchor, head] = where === undefined ? [0, length] : where === 'start' ? [0, 0] : where === 'end' ? [length, length]
      : 'head' in where ? [at(where.anchor), at(where.head)] : Array(2).fill(ed.posAtCoords(where, false))
    ed.focus()
    ed.dispatch({ selection: { anchor, head } })
    // A press goes on as one in the cell: from there one selects with the mouse.
    if (press?.button !== 0) return
    const { clientX, clientY, detail, shiftKey } = press
    const same = { clientX, clientY, detail, shiftKey, button: 0, buttons: 1, bubbles: true, cancelable: true, view: window }
    ed.contentDOM.dispatchEvent(new MouseEvent('mousedown', same))
  }

  /** @param {string} doc @param {string} label @returns {View} */
  editor(doc, label) {
    /** @type {View} */
    const ed = new EditorView({
      dispatchTransactions: (trs, of) => this.send(trs, of),
      state: EditorState.create({
        doc,
        extensions: [
          fits,
          looks,
          notesHere(this),
          EditorView.lineWrapping,
          onlyChosen,
          ofMenu(this.view),
          pastingIn(this.view, () => this.now),
          wraps(() => ({ view: this.view, cell: this.now })),
          pairs(() => ({ view: this.view, cell: this.now })),
          // The key to the table's handles.
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-keyshortcuts': mac ? 'Meta+/' : 'Control+/' }),
          Prec.highest(keymap.of(this.keys())),
          keymap.of(standardKeymap),
          // To the find bar, or to another part of the window: then it stays, for when the keys come back.
          EditorView.domEventHandlers({ blur: () => void setTimeout(() => this.left(ed)) }),
        ],
      }),
    })
    return ed
  }

  /** @param {View} ed */
  left(ed) {
    if (this.now?.ed === ed && !ed.hasFocus && document.hasFocus()) this.close(false)
  }

  /** The cell is only shown again. @param {boolean} keys they go to the text, which gives them on when its selection is in a cell */
  close(keys) {
    const on = this.now
    if (on === null) return
    this.now = null
    if (keys) this.view.focus()
    this.drop(on)
  }

  /** @param {Open} on */
  drop({ ed, td }) {
    ed.destroy()
    td.classList.remove('md-on')
    const { view } = this
    const dom = td.closest('.md-table')
    const place = dom && view.contentDOM.contains(dom) ? foundAt(view.state, view.posAtDOM(dom)) : null
    const at = place && this.whereIs(place, td)
    if (place && at) drawCell(view, td, tableOf(view.state, place).rows[at.r]?.cells[at.c], place.widget.fixed)
  }

  /** @param {Found} found @param {HTMLTableCellElement} td */
  whereIs(found, td) {
    const tr = td.parentElement
    const r = tr === null ? -1 : [...(tr.closest('table')?.rows ?? [])].indexOf(/** @type {HTMLTableRowElement} */ (tr))
    return r < 0 ? null : { r, c: td.cellIndex, found }
  }

  /** Its table was made anew: the cell goes there. @param {HTMLTableCellElement | undefined} td */
  moveTo(td) {
    const on = this.now
    if (on === null || td === undefined) return
    const { had } = this
    td.replaceChildren(on.ed.dom)
    td.classList.add('md-on')
    on.td = td
    // Safari puts the caret at the start of an element that was moved, and says so a moment later.
    if (had) queueMicrotask(() => {
      if (this.now !== on) return
      on.ed.contentDOM.blur()
      on.ed.focus()
      this.take(this.view.state.selection.main)
    })
  }

  /**
   * Somebody else took the cell away. The keys go to the text beside the table, and not into a cell that is another one's.
   * @param {Open} on @param {boolean} had
   */
  leave(on, had) {
    const { state } = this.view
    const found = foundAt(state, state.selection.main.head)
    if (found === null || !had) return this.close(had)
    const pos = found.to < state.doc.length ? found.to + 1 : found.from - 1
    // There is only the table: nothing has the keys then.
    if (pos < 0) return this.close(false)
    this.close(true)
    this.view.dispatch({ selection: { anchor: pos } })
  }

  /** The table and the row of the open cell. */
  here() {
    const on = /** @type {Open} */ (this.now)
    const found = /** @type {Found} */ (foundAt(this.view.state, on.from))
    return { found, table: tableOf(this.view.state, found), r: on.r, c: on.c }
  }

  /** Out of the table, to the line before or after it. At an edge of the file there is none, and one stays. @param {boolean} up */
  out(up) {
    const { found: { from, to } } = this.here()
    if (up && from > 0) this.view.dispatch({ selection: { anchor: from - 1 }, scrollIntoView: true })
    else if (!up && to < this.view.state.doc.length) this.view.dispatch({ selection: { anchor: to + 1 }, scrollIntoView: true })
    return true
  }

  /** Escape: to a line beside the table, below it when there is one. */
  leaveKeys() {
    const { found: { from, to } } = this.here()
    if (to < this.view.state.doc.length) return this.out(false)
    if (from > 0) return this.out(true)
    // There is only the table: nothing has the keys then.
    const { ed } = /** @type {Open} */ (this.now)
    this.close(false)
    ed.contentDOM.blur()
    return true
  }

  /** On to an empty line right above or below the table, which is made when there is none. @param {boolean} up */
  beside(up) {
    const { found } = this.here()
    lineBeside(this.view, found, up)
    return true
  }

  /** The next cell, by so many, in the order one reads. @param {number} by @param {Where} [where] */
  step(by, where) {
    const { found, table, r, c } = this.here()
    const n = r * table.width + c + by
    if (n < 0 || n >= table.rows.length * table.width) return false
    return this.open(found, Math.floor(n / table.width), n % table.width, where)
  }

  /** A row below the last one, and into it. @param {number} c */
  addRow(c) {
    const { found, table, r } = this.here()
    const to = table.rows.length
    return this.edit(found, addRow(this.view.state, table, to), { r, c: this.now?.c ?? c }, { r: to, c }, 'input.table')
  }

  /**
   * Rows or columns of a table change, in one step to undo, and the caret goes to a cell of what it is then.
   * @param {Found} found @param {readonly Change[]} changes
   * @param {{ r: number, c: number }} seat where the caret is before it: there an undo brings it back
   * @param {{ r: number, c: number } | null} to null when there is no table any more: the caret is where it was
   * @param {string} userEvent @param {boolean} [same] the cell is the same one, and the caret stays between the same letters
   * @param {import('../carry.js').Move} [move] the notes go along with it
   */
  edit(found, changes, seat, to, userEvent, same = false, move) {
    const { view } = this
    if (!canType(view.state)) return false
    const place = chosen(view.state)
    const { main } = view.state.selection
    const from = tableOf(view.state, found).rows[seat.r]?.cells[seat.c]?.from ?? 0
    /** @type {{ anchor: number, head: number } | null} */
    let inside = null
    if (place?.found === found && place.r === seat.r && place.c === seat.c) {
      if (same && place.cell !== undefined) inside = { anchor: main.anchor - from, head: main.head - from }
    } else view.dispatch({ selection: { anchor: placeOf(view.state, found, seat).to } })
    /** @param {State} state @param {Found | null} now @returns {{ anchor: number, head: number }} */
    const goes = (state, now) => {
      if (now === null || to === null) return { anchor: found.from, head: found.from }
      const cell = placeOf(state, now, to)
      const at = (/** @type {number} */ n) => Math.max(cell.from, Math.min(cell.from + n, cell.to))
      return inside === null ? { anchor: cell.to, head: cell.to } : { anchor: at(inside.anchor), head: at(inside.head) }
    }
    if (changes.length > 0) {
      const { doc } = view.state
      const then = view.state.update({ changes }).state
      const selection = to === null ? { anchor: changes[0]?.from ?? 0 } : goes(then, foundAt(then, found.from))
      view.dispatch({ changes, selection, userEvent, annotations: [isolateHistory.of('full'), ...(move ? [moving.of(move)] : [])] })
      // The document may have refused it.
      if (view.state.doc === doc) to = seat
      else if (to === null) {
        view.dispatch({ scrollIntoView: true })
        view.focus()
        return true
      }
    }
    if (to === null) return false
    const now = foundAt(view.state, found.from)
    return this.open(now, to.r, to.c, goes(view.state, now))
  }

  /** The line of dashes that somebody writes below a new header goes: the table has it. @param {number} width */
  meantRule(width) {
    const { ed, from } = /** @type {Open} */ (this.now)
    const { doc } = ed.state
    if (this.view.state.field(made, false) !== from || !isRule(doc.toString(), width)) return false
    ed.dispatch({ changes: { from: 0, to: doc.length }, userEvent: 'delete', annotations: isolateHistory.of('full') })
    return true
  }

  /** The row that one is in goes one up or down, as a line of the text does by the same key. @param {-1 | 1} by */
  moveRow(by) {
    const { table, r, c } = this.here()
    const to = r + by
    if (r > 0 && to > 0 && to < table.rows.length) {
      const hands = handlesOf(this.now?.td)
      hands?.go({ r, c })
      hands?.move('row', r, to)
    }
    return true
  }

  /** @returns {import('/sdk/1/editor.js').view.KeyBinding[]} */
  keys() {
    const { view } = this
    /** @param {boolean} down @returns {(ed: View) => boolean} */
    const upDown = (down) => (ed) => {
      const { main } = ed.state.selection
      const to = ed.moveVertically(main, down)
      const at = ed.coordsAtPos(main.head, main.assoc || 1)
      // Another line of the same cell: the editor's own.
      if (!main.empty) return false
      const top = ed.coordsAtPos(to.head, to.assoc || 1)?.top
      if (to.head !== main.head && at && top !== undefined && Math.abs(top - at.top) > 4) return false
      const { found, table, r, c } = this.here()
      const next = r + (down ? 1 : -1)
      if (!table.rows[next]) return this.out(!down)
      const td = tdOf(view, found.from, next, c)?.getBoundingClientRect()
      return this.open(found, next, c, td && at ? { x: at.left, y: down ? td.top + 12 : td.bottom - 12 } : 'start')
    }
    /** @param {boolean} right @returns {(ed: View) => boolean} */
    const side = (right) => (ed) => {
      const { empty, head } = ed.state.selection.main
      const on = right === (ed.textDirectionAt(head) === Direction.LTR)
      if (!empty || head !== (on ? ed.state.doc.length : 0)) return false
      return this.step(on ? 1 : -1, on ? 'start' : 'end') || this.out(!on)
    }
    /** What the document does, wherever in it the caret is. @param {(view: View) => boolean} run */
    const doc = (run) => () => {
      run(view)
      return true
    }
    /** @param {boolean} split */
    const link = (split) => () => {
      const { head } = view.state.selection.main
      const spot = this.now?.td.getBoundingClientRect() ?? null
      return followAt(view, head, 1, split, spot) || followAt(view, head, -1, split, spot)
    }
    return [
      { key: 'Tab', run: () => this.step(1) || this.addRow(0), shift: () => this.step(-1) || true },
      {
        key: 'Enter',
        run: () => {
          const { found, table, r, c } = this.here()
          if (this.meantRule(table.width)) return true
          return table.rows[r + 1] ? this.open(found, r + 1, c) : this.addRow(c)
        },
        shift: (ed) => {
          ed.dispatch(ed.state.replaceSelection('<br>'), { userEvent: 'input', scrollIntoView: true })
          return true
        },
      },
      { key: 'Mod-Enter', run: () => this.beside(false), shift: () => this.beside(true) },
      { key: 'ArrowDown', run: upDown(true) },
      { key: 'ArrowUp', run: upDown(false) },
      { key: 'ArrowRight', run: side(true) },
      { key: 'ArrowLeft', run: side(false) },
      { key: 'Escape', run: () => escape(view) },
      { key: 'Alt-ArrowUp', run: () => this.moveRow(-1) },
      { key: 'Alt-ArrowDown', run: () => this.moveRow(1) },
      {
        key: 'Mod-/',
        run: () => {
          const { r, c } = this.here()
          return handlesOf(this.now?.td)?.enter({ r, c }) ?? false
        },
        preventDefault: true,
      },
      { key: 'PageDown', run: doc(cursorPageDown) },
      { key: 'PageUp', run: doc(cursorPageUp) },
      { key: 'Mod-Home', mac: 'Cmd-ArrowUp', run: doc(cursorDocStart) },
      { key: 'Mod-End', mac: 'Cmd-ArrowDown', run: doc(cursorDocEnd) },
      { mac: 'Cmd-Home', run: doc(cursorDocStart) },
      { mac: 'Cmd-End', run: doc(cursorDocEnd) },
      {
        // All of the cell, and once more all of the document. From an empty cell nothing: who clears a cell means no more than it.
        key: 'Mod-a',
        run: (ed) => {
          const { from, to } = ed.state.selection.main
          const { length } = ed.state.doc
          return length === 0 || (to - from === length && doc(selectAll)())
        },
      },
      { key: 'Mod-z', run: doc(undone), shift: doc(redo), preventDefault: true },
      { key: 'Mod-y', run: doc(redo), preventDefault: true },
      { key: 'Mod-u', run: doc(undoSelection), shift: doc(redoSelection), preventDefault: true },
      { key: 'Mod-f', run: doc(openSearchPanel), preventDefault: true },
      ...searchKeys(() => view),
      { key: 'Mod-Alt-g', run: doc(gotoLine), preventDefault: true },
      ...formatKeys(() => ({ view, cell: this.now })),
      { key: 'Alt-Enter', run: link(false) },
      { key: 'Mod-Alt-Enter', run: link(true) },
      ...foldKeys.map((k) => ({ ...k, run: doc(k.run) })),
    ]
  }

  destroy() {
    this.over = true
    this.now?.ed.destroy()
    this.now = null
  }
}
/** The keys for the next hit and the one before, in the text and in a cell. @param {(at: View) => View} of the document's own editor */
function searchKeys(of) {
  const go = (/** @type {typeof findNext} */ find) => (/** @type {View} */ at) => of(at).plugin(cells)?.search(find) ?? false
  return ['Mod-g', 'F3'].map((key) => ({ key, run: go(findNext), shift: go(findPrevious), preventDefault: true }))
}

/** The editor of cells: `view.plugin(cells)`. */
export const cells = ViewPlugin.fromClass(Cells)

/** Escape closes the find bar first, as in the text. @param {View} view */
function escape(view) {
  if (onHandle()) return onHandle()?.back() ?? false
  const plugin = view.plugin(cells)
  if (!plugin?.now?.ed.hasFocus) return false
  return closeSearchPanel(view) || plugin.leaveKeys()
}

// ── On the screen ──

/** The cell at a place in the text, when it is in a table on the page. @param {View} view @param {number} pos */
function tdAt(view, pos) {
  const place = placeAt(view.state, pos)
  return place && tdOf(view, place.found.from, place.r, place.c)
}

/**
 * Where a place in the text is on the screen: its cell, when it is in a table.
 * @param {View} view @param {number} pos @returns {{ top: number, bottom: number, left: number } | null}
 */
export const spotOf = (view, pos) => tdAt(view, pos)?.getBoundingClientRect() ?? view.coordsAtPos(pos)

/** @param {View} view @param {HTMLElement} td @param {{ y: string, yMargin: number }} how */
function reveal({ scrollDOM }, td, { y, yMargin }) {
  const [box, at] = [scrollDOM.getBoundingClientRect(), td.getBoundingClientRect()]
  const [over, under] = [at.top - box.top - yMargin, at.bottom - box.top - scrollDOM.clientHeight + yMargin]
  const by = y === 'start' ? over : y === 'end' ? under : y === 'center' ? (over + under) / 2
    // Of a cell higher than the screen the start.
    : over < 0 || at.height > scrollDOM.clientHeight ? over : Math.max(0, under)
  if (Math.abs(by) >= 1) scrollDOM.scrollTop += by
  // A wide table scrolls by itself.
  const scroll = /** @type {HTMLElement} */ (td.closest('.md-scroll'))
  const [left, right] = [td.offsetLeft - scroll.scrollLeft, td.offsetLeft + td.offsetWidth - scroll.scrollLeft - scroll.clientWidth]
  if (left < 0 || td.offsetWidth > scroll.clientWidth) scroll.scrollLeft += left
  else if (right > 0) scroll.scrollLeft += right
}

/** A place in a table is asked to be seen: its row is, and not the whole table. */
const toCell = EditorView.scrollHandler.of((view, range, how) => {
  const td = tdAt(view, range.head)
  if (td === null) return false
  reveal(view, td, how)
  return true
})

// ── From the text into a table ──

/**
 * The caret goes to an empty line right above or below a table, and makes it when there is none.
 * @param {View} view @param {Found} found @param {boolean} up
 */
function lineBeside(view, { from, to }, up) {
  const { doc } = view.state
  const next = up ? (from > 0 ? doc.lineAt(from - 1) : null) : to < doc.length ? doc.lineAt(to + 1) : null
  view.focus()
  if (next?.length === 0) return view.dispatch({ selection: { anchor: next.from }, scrollIntoView: true })
  const at = up ? from : to
  view.dispatch({
    changes: { from: at, insert: '\n' },
    selection: { anchor: up ? at : at + 1 },
    userEvent: 'input',
    scrollIntoView: true,
    annotations: isolateHistory.of('full'),
  })
}

/** A click in the empty space above or below all lines, where the file begins or ends with a table and has no line to go to. */
const inSpace = EditorView.domEventHandlers({
  mousedown(e, view) {
    const { state, contentDOM } = view
    if (e.target !== contentDOM || e.button !== 0 || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey || !canType(state)) return false
    const [first, last] = [contentDOM.firstElementChild, contentDOM.lastElementChild]
    const up = first !== null && e.clientY < first.getBoundingClientRect().top
    if (!up && (last === null || e.clientY <= last.getBoundingClientRect().bottom)) return false
    const found = foundAt(state, up ? 0 : state.doc.length)
    if (found === null || (up ? found.from > 0 : found.to < state.doc.length)) return false
    lineBeside(view, found, up)
    return true
  },
})

/**
 * A key at a table's edge enters it.
 * @param {boolean} down @param {'line' | 'side'} by @returns {(view: View) => boolean}
 */
const into = (down, by) => (view) => {
  const { state } = view
  const { main, ranges } = state.selection
  if (!main.empty || ranges.length > 1 || !canType(state)) return false
  const line = state.doc.lineAt(main.head)
  if (by !== 'line' && main.head !== (down ? line.to : line.from)) return false
  if (by === 'line') {
    const to = view.moveVertically(main, down).head
    if (to >= line.from && to <= line.to && to !== main.head) return false
  }
  const next = down ? line.to + 1 : line.from - 1
  const found = next < 0 || next > state.doc.length ? null : foundAt(state, next)
  if (found === null || foundAt(state, main.head) !== null) return false
  const table = tableOf(state, found)
  const last = down || by === 'line' ? 0 : table.width - 1
  return view.plugin(cells)?.open(found, down ? 0 : table.rows.length - 1, last, down ? 'start' : 'end') ?? false
}
/** The same by the side of the screen: in a line from right to left the arrows go the other way. @param {boolean} right */
const aside = (right) => (/** @type {View} */ view) =>
  into(right === (view.textDirectionAt(view.state.selection.main.head) === Direction.LTR), 'side')(view)

/** Tables, drawn, with cells that are typed in. */
export const drawnTables = () => [
  tables,
  cells,
  kept,
  inSpace,
  toCell,
  picked,
  EditorView.updateListener.of((u) => u.view.plugin(cells)?.after(u)),
  EditorView.domEventObservers({
    // Not at once: the press that brought the keys says a moment later where the caret goes.
    focus: (_, view) => void queueMicrotask(() => view.plugin(cells)?.settle()),
  }),
  Prec.highest(keymap.of([
    { key: 'ArrowDown', run: into(true, 'line') },
    { key: 'ArrowUp', run: into(false, 'line') },
    { key: 'ArrowRight', run: aside(true) },
    { key: 'ArrowLeft', run: aside(false) },
    // The SDK's editor hears this key before a cell does.
    { key: 'Escape', run: escape },
    ...searchKeys((view) => view),
  ])),
]
