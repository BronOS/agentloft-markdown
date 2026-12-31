// The caret's line stays where it is on the screen while the parser, which goes on in the background, finds what the lines around it are:
// a heading is higher than the text it was until then. When the caret is not in sight the editor itself keeps the first line there.

import * as sdk from '/sdk/1/editor.js'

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
      const [at, box] = [v.coordsAtPos(v.state.selection.main.head), v.scrollDOM.getBoundingClientRect()]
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
