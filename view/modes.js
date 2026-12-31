// The three ways one text is shown: Live, Source and Reading. The editor stays the same one, with its text, its caret, what can be
// undone and what is not saved yet; one compartment of it changes. How each mode looks is in `doc.css`, by `data-mode`.

// The whole module, and never a part of it by its name: a name that an older agentloft does not have would stop the page from loading.
import * as sdk from '/sdk/1/editor.js'
import { bar } from './bar.js'
import { brackets } from './brackets.js'
import { lastFormat } from './format.js'
import { inserting } from './insert.js'
import { looks, writing } from './keys.js'
import { drawnText, ticked, ticks } from './live/draw.js'
import { folded } from './live/headings.js'
import { placing } from './live/placed.js'
import { refs } from './live/refs.js'
import { notes } from './notes.js'
import { textPairs } from './pairs.js'
import { pasting } from './paste.js'
import { pictures } from './pictures.js'
import { savedPictures } from './saving.js'
import { draft } from './properties/draft.js'
import { partOf } from './properties/part.js'
import { props } from './properties/state.js'
import { passOver, recorded, steps, strays } from './properties/steps.js'
import { sourceLooks } from './source.js'
import { standardLists } from './standard.js'
import { cells, spotOf } from './tables/cells.js'
import { known, theFile } from './there.js'

const { Compartment, EditorState, Facet, Prec, Transaction } = sdk.state
const { EditorView, ViewPlugin, highlightActiveLineGutter, lineNumbers } = sdk.view

/** @typedef {'live' | 'source' | 'reading'} Mode */

const isMode = (/** @type {unknown} */ m) => m === 'live' || m === 'source' || m === 'reading'

/** @type {import('/sdk/1/editor.js').state.Facet<Mode, Mode>} */
const shown = Facet.define({ combine: (all) => all[0] ?? 'live' })
const box = new Compartment()

/** What the text is shown as. @param {import('/sdk/1/editor.js').state.EditorState} state */
export const modeOf = (state) => state.facet(shown)

/** @param {Mode} mode @returns {import('/sdk/1/editor.js').state.Extension} */
function only(mode) {
  const all = [shown.of(mode), EditorView.editorAttributes.of({ 'data-mode': mode })]
  // Last of all extensions, so the numbers stand where the SDK's own do: between the notes' numbers and the text.
  if (mode === 'source') return [...all, sourceLooks, recorded(true), Prec.lowest([lineNumbers(), highlightActiveLineGutter()])]
  // Of a file that can be changed only Reading says that it cannot; of any other the SDK's editor does it in each mode.
  if (mode === 'reading') return [...all, drawnText, EditorState.readOnly.of(true), EditorView.editable.of(false)]
  // The menu's keys come before those of the text, while it is open.
  return [...all, inserting, writing, drawnText, bar]
}

/**
 * A text that is read-only stays as it is. `readOnly` alone only asks each command to look, and not all do: the Markdown language's Enter,
 * Backspace and pasting of an address, or the undo of a selection, which goes past every filter of the state too. So the one door that all
 * changes come through is watched. The window's own text, a change on the disk, still arrives: it alone stays out of the history. And one
 * act of the person's passes: a box that is ticked in Reading, unless the file itself is read-only.
 */
const locked = ViewPlugin.define((view) => {
  const send = view.dispatch
  view.dispatch = (/** @type {any[]} */ ...given) => {
    const [first] = given
    /** @type {readonly import('/sdk/1/editor.js').state.Transaction[]} */
    const all = given.length === 1 && first instanceof Transaction ? [first]
      : given.length === 1 && Array.isArray(first) ? first
      : [view.state.update(...given)]
    const no = all.findIndex((tr) => tr.docChanged && tr.startState.readOnly && tr.annotation(Transaction.addToHistory) !== false
      && !(tr.annotation(ticked) === true && tr.startState.facet(ticks)))
    // What comes after a refused one was made for the text it would have left.
    const [one] = all
    if (no < 0 && all.length === 1 && one !== undefined && strays(one)) send(passOver(one))
    else if (no !== 0) send(no < 0 ? all : all.slice(0, no))
  }
  return {}
})

/** The modes as an extension of the editor. @param {Mode} mode the first one @param {import('/sdk/1/view.js').OpenFile} file */
export const modes = (mode, file) => [
  EditorView.lineWrapping, standardLists, theFile.of(file), locked, placing, brackets, notes, draft, props, steps, folded, refs, known,
  pictures, pasting, savedPictures, lastFormat, looks, textPairs, ticks.of(!file.readOnly), box.of(only(mode)),
]

/**
 * Shows the text as `mode`. The line of the caret stays where it is on the screen, and when the caret is not in sight, the first one there.
 * @param {import('/sdk/1/editor.js').view.EditorView} view
 * @param {Mode} mode
 */
export function showAs(view, mode) {
  if (modeOf(view.state) === mode) return
  // What is typed in the properties and not in the text yet is decided now, as when the keys leave them.
  partOf(view)?.finish()
  const { scrollTop } = view.scrollDOM
  const { top, bottom } = view.scrollDOM.getBoundingClientRect()
  const caret = view.state.selection.main.head
  const at = spotOf(view, caret)
  const seen = at !== null && at.top >= top && at.bottom <= bottom
  const { left } = view.contentDOM.getBoundingClientRect()
  const pos = seen ? caret : view.posAtCoords({ x: left, y: top + view.defaultLineHeight / 2 }, false)
  const y = (seen ? at : spotOf(view, pos))?.top ?? top
  // Who is at the very top stays there: the first line does not begin at the same height in each mode.
  const to = EditorView.scrollIntoView(pos, scrollTop > 0 ? { y: 'start', yMargin: y - top } : { y: 'nearest' })
  const typing = view.hasFocus || view.plugin(cells)?.now?.ed.hasFocus || partOf(view)?.hasKeys()
  view.dispatch({ effects: [box.reconfigure(only(mode)), to] })
  // An element that begins or ends to be typed in may lose the keys.
  if (typing && !view.hasFocus) view.focus()
}

/**
 * What a page keeps for the next one: how the file is shown, and what ⌘E goes back to from Source.
 * @typedef {{ mode: Mode, back: Mode }} Kept
 */

/** @param {unknown} kept what an earlier page kept; anything else is a file that is new here @returns {Kept} */
export function begin(kept) {
  const { mode, back } = /** @type {Record<string, unknown>} */ (typeof kept === 'object' && kept !== null ? kept : {})
  return /** @type {Kept} */ ({ mode: isMode(mode) ? mode : 'live', back: isMode(back) && back !== 'source' ? back : 'live' })
}

/** After a change to `to`. @param {Kept} was @param {Mode} to @returns {Kept} */
export const next = (was, to) => ({ mode: to, back: to === 'source' ? was.back : to })

/** What ⌘E shows: Source, and from there what was before it. @param {Kept} now @returns {Mode} */
export const other = (now) => (now.mode === 'source' ? now.back : 'source')
