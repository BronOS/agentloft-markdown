// The caret's line stays where it is on the screen while the parser, which goes on in the background, finds what the lines around it are:
// a heading is higher than the text it was until then. When the caret is not in sight the editor itself keeps the first line there.

import * as sdk from '/sdk/1/editor.js'
import { spotOf } from '../tables/cells.js'

const { EditorView, ViewPlugin } = sdk.view
const { syntaxTree } = sdk.language

export const still = ViewPlugin.define((view) => {
  /** Where the caret was last, from the top of the screen, and how far the text was scrolled. */
  /** @type {{ y: number, scrolled: number } | null} */
  let seen = null
  let gone = false
  const look = () => view.requestMeasure({
    key: still,
    read(v) {
      const [at, box] = [spotOf(v, v.state.selection.main.head), v.scrollDOM.getBoundingClientRect()]
      seen = at === null ? null : { y: at.top - box.top, scrolled: v.scrollDOM.scrollTop }
    },
  })
  look()
  return {
    update(u) {
      if (u.docChanged || u.selectionSet || u.geometryChanged) look()
      const read = syntaxTree(u.startState)
      if (u.docChanged || u.selectionSet || read === syntaxTree(u.state)) return
      // What was read below the screen changes nothing on it.
      if (read.length >= Math.min(view.viewport.to, u.state.doc.length)) return
      const { scrollTop, clientHeight } = view.scrollDOM
      // At the very top one stays at the very top.
      if (seen === null || scrollTop === 0) return
      const yMargin = seen.y + seen.scrolled - scrollTop
      if (yMargin < 0 || yMargin > clientHeight) return
      const { state } = u
      // An update cannot begin another one.
      queueMicrotask(() => {
        if (gone || view.state !== state) return
        view.dispatch({ effects: EditorView.scrollIntoView(state.selection.main.head, { y: 'start', yMargin }) })
      })
    },
    destroy() {
      gone = true
    },
  }
})

/**
 * Does something that makes a line higher or lower, and what one looks at stays: the caret's line, or the first one on the screen that is
 * there from its top on.
 * @param {import('./lines.js').View} view @param {() => void} change
 */
export function inPlace(view, change) {
  const { top, bottom } = view.scrollDOM.getBoundingClientRect()
  const topOf = (/** @type {number} */ pos) => {
    const at = spotOf(view, pos)
    return at !== null && at.top >= top && at.top < bottom ? at.top : null
  }
  let pos = view.state.selection.main.head
  let y = view.hasFocus ? topOf(pos) : null
  for (let line = view.contentDOM.firstElementChild; line !== null && y === null; line = line.nextElementSibling) {
    if (!line.classList.contains('cm-line') || line.getBoundingClientRect().top < top - 1) continue
    pos = view.posAtDOM(line)
    y = topOf(pos)
    if (y === null) break
  }
  change()
  view.dispatch(y === null ? {} : { effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: y - top }) })
}
