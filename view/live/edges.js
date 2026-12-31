// Hidden marks have no width, so on the screen the edge of a line and the edge of its last words are one place, and the editor may take
// either: `some **bold|**`. Who goes to the edge of a line means the line's: what is typed there is not bold, and what is deleted up to
// there takes the marks along.

import * as sdk from '/sdk/1/editor.js'
import { propertiesEnd, readLine } from './lines.js'
import { outside } from './marks.js'
import { placed } from './placed.js'

const { EditorSelection, EditorState } = sdk.state

/** @typedef {import('./lines.js').State} State */

/**
 * The edge of the line when only hidden marks are between it and `pos`, else `pos`. `other` is the other end of what is selected or
 * deleted: a piece that both are in stays as it is, so a double click takes the word alone.
 * @param {State} state @param {number} pos @param {number} other @param {boolean} held the mouse selects, and marks do not come meanwhile
 */
function edge(state, pos, other, held) {
  if (pos < propertiesEnd(state)) return pos
  const line = state.doc.lineAt(pos)
  const ranges = state.field(placed) ? state.selection.ranges : []
  const touched = (/** @type {number} */ from, /** @type {number} */ to) => ranges.some((r) => r.from <= to && r.to >= from)
  const hidden = (/** @type {number} */ from, /** @type {number} */ to) =>
    (pos === other || other <= from || other >= to) && (!touched(from, to) || (held && pos !== other))
  const { title, words, tail } = readLine(state, line)
  // `[!NOTE]` stands for a name or a title: beside them one is at the title.
  if (title !== null && pos >= title.mark && pos < title.title && hidden(line.from, line.to)) return title.title
  for (const side of /** @type {const} */ ([-1, 1])) {
    const { pos: to, within } = outside(state, pos, side, hidden)
    if (to === pos) continue
    // In the middle of a line one goes beside the piece only from between the characters of its mark.
    if (within || to === (side < 0 ? words : tail)) return to
  }
  return pos
}

export const atEdges = EditorState.transactionFilter.of((tr) => {
  const { startState: state } = tr
  if (tr.docChanged) {
    if (!tr.isUserEvent('delete')) return tr
    /** @type {{ from: number, to: number }[]} */
    const more = []
    tr.changes.iterChangedRanges((from, to) => {
      const [a, b] = [edge(state, from, to, false), edge(state, to, from, false)]
      if (a < from) more.push({ from: a, to: from })
      if (b > to) more.push({ from: to, to: b })
    })
    return more.length > 0 ? [tr, { changes: more }] : tr
  }
  // What is found and what a page asks for is where it was said to be.
  if (!tr.selection || !tr.isUserEvent('select') || tr.isUserEvent('select.search')) return tr
  const held = tr.isUserEvent('select.pointer')
  let moved = false
  const ranges = tr.selection.ranges.map((r) => {
    const head = edge(state, r.head, r.anchor, held)
    const anchor = r.empty ? head : edge(state, r.anchor, r.head, held)
    if (head === r.head && anchor === r.anchor) return r
    moved = true
    return r.empty ? EditorSelection.cursor(head, r.assoc, r.bidiLevel ?? undefined, r.goalColumn)
      : EditorSelection.range(anchor, head, r.goalColumn, r.bidiLevel ?? undefined)
  })
  return moved ? [tr, { selection: EditorSelection.create(ranges, tr.selection.mainIndex) }] : tr
})
