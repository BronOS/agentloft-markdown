// The keys for one who writes: bold, italic and a link, a mark typed over what is selected, Enter below the header of a table, and the ends
// of lists, quotes and headings.
// They come before the keys of the SDK's language, which does the rest of a list: it goes on with it at Enter, and numbers it.

import * as sdk from '/sdk/1/editor.js'
import { press, wrap } from './format.js'
import { dropMark, endItem, endQuote, moveItems, plainHeading, putBelow } from './lists.js'
import { isAway } from './live/headings.js'
import { propertiesEnd, readLine } from './live/lines.js'
import { parsedTo, tableAt, tableFromHeader } from './tables/edits.js'
import { canType, foundAt } from './tables/found.js'
import { made, making } from './tables/made.js'

const { Prec } = sdk.state
const { EditorView, ViewPlugin, keymap } = sdk.view
const { isolateHistory } = sdk.commands

/** @typedef {import('./live/lines.js').View} View */
/** @typedef {import('./format.js').Kind} Kind */
/**
 * The document's editor, and the cell when the key was pressed in one.
 * @typedef {{ view: View, cell: import('./format.js').Into | null }} At
 */

/**
 * The keys for a look, for the text and for a cell.
 * @param {(ed: View) => At} at @returns {import('/sdk/1/editor.js').view.KeyBinding[]}
 */
export function formatKeys(at) {
  const run = (/** @type {Kind | 'link'} */ kind) => (/** @type {View} */ ed) => {
    const { view, cell } = at(ed)
    press(view, kind, cell)
    // Also where there is nothing to do: the editor has something else on one of these keys.
    return canType(view.state)
  }
  return [
    { key: 'Mod-b', run: run('bold'), preventDefault: true },
    { key: 'Mod-i', run: run('italic'), preventDefault: true },
    { key: 'Mod-k', run: run('link'), preventDefault: true },
  ]
}

/** A mark that is typed over what is selected goes around it. @param {(ed: View) => At} at */
export const wraps = (at) => EditorView.inputHandler.of((ed, from, to, text) => {
  const { main } = ed.state.selection
  // What an input method writes is its own.
  if (main.empty || from !== main.from || to !== main.to || ed.composing) return false
  const { view, cell } = at(ed)
  return wrap(view, text, cell)
})

/** Enter at the end of a header row makes the table, and one types on in its first cell. @param {View} view */
function makeTable(view) {
  const { state } = view
  const { main, ranges } = state.selection
  if (!canType(state) || !main.empty || ranges.length > 1) return false
  const line = state.doc.lineAt(main.head)
  if (!/\|\s*$/.test(line.text) || /\S/.test(line.text.slice(main.head - line.from)) || line.from < propertiesEnd(state)) return false
  const changes = tableFromHeader(parsedTo(state, line.to) ?? state, line.from)
  if (changes.length === 0) return false
  const then = state.update({ changes, filter: false })
  const head = then.changes.mapPos(line.from + line.text.indexOf('|'), 1)
  const cell = tableAt(parsedTo(then.state, then.changes.mapPos(line.to, 1)) ?? then.state, head)?.rows[1]?.cells[0]
  view.dispatch({
    changes,
    selection: { anchor: cell?.from ?? head },
    ...(cell === undefined ? {} : { effects: making.of(cell.from) }),
    userEvent: 'input.table',
    scrollIntoView: true,
    annotations: isolateHistory.of('full'),
  })
  return true
}

/**
 * @param {(state: import('./live/lines.js').State) => import('./lists.js').Done | null} change @param {string} [userEvent]
 * @returns {(view: View) => boolean}
 */
const inList = (change, userEvent = 'input.list') => (view) => {
  const { state } = view
  // The parser takes a list of the properties for one of the text.
  if (!canType(state) || state.selection.main.from < propertiesEnd(state)) return false
  const done = change(state)
  if (done === null) return false
  if (!done.changes.empty) {
    view.dispatch({ ...done, userEvent, scrollIntoView: true, annotations: isolateHistory.of('full') })
  }
  return true
}

/** `- ` that is typed below a numbered item goes to its place there, in a step of its own: one undo gives back what was typed. */
const belowNumber = EditorView.inputHandler.of((view, from, to, text, insert) => {
  const { state } = view
  if (text !== ' ' || from !== to || view.composing || !canType(state) || state.selection.ranges.length > 1) return false
  const line = state.doc.lineAt(from)
  if (!/^[ \t>]*(?:\d{1,9}[.)][ \t]+)?[-+*]$/.test(line.text.slice(0, from - line.from))) return false
  view.dispatch(insert())
  inList(putBelow)(view)
  return true
})

/** How far a hand moves in a click, in pixels. */
const STILL = 4

/** A press in the empty space below the text, which may become a click there. */
const pressed = ViewPlugin.define(() => ({
  /** @type {{ x: number, y: number } | null} */
  now: null,
}))

/** A line below the last one, to type in. @param {View} view */
function newLine(view) {
  const { state } = view
  const last = state.doc.line(state.doc.lines)
  const { raw, indent } = readLine(state, last)
  // Right below a list or a quote the words would still be its own, and those below HTML too.
  const apart = raw === null ? indent > 0 : raw.language === null || indent > 0
  const insert = apart ? '\n\n' : '\n'
  view.dispatch({
    changes: { from: last.to, insert },
    selection: { anchor: last.to + insert.length },
    userEvent: 'input',
    scrollIntoView: true,
    annotations: isolateHistory.of('full'),
  })
}

/** A click below the text begins a new line there, unless the last one is empty. Below a table `tables/cells.js` does so. */
const below = [pressed, EditorView.domEventHandlers({
  mousedown(e, view) {
    const press = view.plugin(pressed)
    if (press === null) return false
    press.now = null
    const { state, contentDOM } = view
    const plain = e.button === 0 && e.detail === 1 && !(e.shiftKey || e.altKey || e.metaKey || e.ctrlKey)
    const end = contentDOM.lastElementChild?.getBoundingClientRect().bottom ?? Infinity
    // The click that closes a menu is no more than that.
    if (!plain || e.target !== contentDOM || e.clientY <= end || document.querySelector(':popover-open') !== null) return false
    const last = state.doc.line(state.doc.lines)
    if (!canType(state) || !/\S/.test(last.text) || foundAt(state, last.to) !== null || isAway(state, last.to)) return false
    press.now = { x: e.clientX, y: e.clientY }
    return false
  },
  mousemove(e, view) {
    const press = view.plugin(pressed)
    // Who drags selects, also when the hand comes back.
    if (press?.now && Math.hypot(e.clientX - press.now.x, e.clientY - press.now.y) >= STILL) press.now = null
  },
  click(e, view) {
    const press = view.plugin(pressed)
    if (!press?.now) return false
    const { x, y } = press.now
    press.now = null
    if (Math.hypot(e.clientX - x, e.clientY - y) >= STILL || !view.state.selection.main.empty) return false
    newLine(view)
    // A file of nothing but properties had no place for the keys at the press.
    view.focus()
    return true
  },
})]

const ofText = (/** @type {View} */ view) => ({ view, cell: null })
/** In the text, in Live and in Source. */
export const looks = Prec.highest(keymap.of(formatKeys(ofText)))
/** In the text, only in Live. */
export const writing = [
  wraps(ofText),
  belowNumber,
  below,
  made,
  Prec.highest(keymap.of([
    { key: 'Enter', run: (view) => makeTable(view) || inList(endItem)(view) || inList(endQuote)(view) },
    { key: 'Backspace', run: (view) => inList(plainHeading, 'delete.heading')(view) || inList(dropMark, 'delete.list')(view) },
    { key: 'Tab', run: inList((s) => moveItems(s, false)), shift: inList((s) => moveItems(s, true)) },
  ])),
]
