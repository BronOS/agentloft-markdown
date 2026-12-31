// The keys for one who writes: bold, italic and a link, a mark typed over what is selected, Enter below the header of a table, and lists.
// They come before the keys of the SDK's language, which does the rest of a list: it goes on with it at Enter, and numbers it.

import * as sdk from '/sdk/1/editor.js'
import { press } from './format.js'
import { endItem, moveItems } from './lists.js'
import { propertiesEnd } from './live/lines.js'
import { parsedTo, tableAt, tableFromHeader } from './tables/edits.js'
import { canType } from './tables/found.js'

const { Prec } = sdk.state
const { EditorView, keymap } = sdk.view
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

/** @type {Record<string, Kind>} */
const TYPED = { '*': 'italic', _: 'italic', '`': 'code' }
/** A mark that is typed over what is selected goes around it. @param {(ed: View) => At} at */
export const wraps = (at) => EditorView.inputHandler.of((ed, from, to, text) => {
  const kind = TYPED[text]
  const { main } = ed.state.selection
  // What an input method writes is its own.
  if (kind === undefined || main.empty || from !== main.from || to !== main.to || ed.composing) return false
  const { view, cell } = at(ed)
  return press(view, kind, cell, text === '_' ? text : undefined)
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
    userEvent: 'input.table',
    scrollIntoView: true,
    annotations: isolateHistory.of('full'),
  })
  return true
}

/** @param {(state: import('./live/lines.js').State) => import('./lists.js').Done | null} change @returns {(view: View) => boolean} */
const inList = (change) => (view) => {
  const { state } = view
  // The parser takes a list of the properties for one of the text.
  if (!canType(state) || state.selection.main.from < propertiesEnd(state)) return false
  const done = change(state)
  if (done === null) return false
  if (!done.changes.empty) {
    view.dispatch({ ...done, userEvent: 'input.list', scrollIntoView: true, annotations: isolateHistory.of('full') })
  }
  return true
}

const ofText = (/** @type {View} */ view) => ({ view, cell: null })
/** In the text, in Live and in Source. */
export const looks = Prec.highest(keymap.of(formatKeys(ofText)))
/** In the text, only in Live. */
export const writing = [
  wraps(ofText),
  Prec.highest(keymap.of([
    { key: 'Enter', run: (view) => makeTable(view) || inList(endItem)(view) },
    { key: 'Tab', run: inList((s) => moveItems(s, false)), shift: inList((s) => moveItems(s, true)) },
  ])),
]
