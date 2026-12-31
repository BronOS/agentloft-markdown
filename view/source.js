// What the parser takes for something else, in Source: the properties at the top for a heading, and the `[!NOTE]` of a callout for a link.
// They only lose that look (`doc.css`). All colours there are the SDK's.

import * as sdk from '/sdk/1/editor.js'
import { calloutOf } from './live/blocks.js'
import { propertiesEnd } from './live/lines.js'

const { Prec } = sdk.state
const { Decoration, ViewPlugin } = sdk.view
const { syntaxTree } = sdk.language

const PROPERTY = Decoration.line({ class: 'src-prop' })
const FENCE = Decoration.line({ class: 'src-prop src-fence' })
const KIND = Decoration.mark({ class: 'src-kind' })

/** @param {import('./live/lines.js').View} view */
function drawn({ state, visibleRanges }) {
  const { doc } = state
  const top = propertiesEnd(state)
  /** @type {import('./live/lines.js').Drawn[]} */
  const out = []
  for (const { from, to } of visibleRanges) {
    for (let at = doc.lineAt(from).from; at < Math.min(to, top);) {
      const line = doc.lineAt(at)
      out.push((line.from === 0 || line.to === top ? FENCE : PROPERTY).range(line.from))
      at = line.to + 1
    }
    syntaxTree(state).iterate({
      from,
      to,
      enter(n) {
        const callout = n.name === 'Blockquote' && n.from >= top ? calloutOf(state, n.node) : null
        if (callout !== null) out.push(KIND.range(callout.mark, callout.title))
      },
    })
  }
  return Decoration.set(out, true)
}

/** Last of all, so around the colours of the SDK. */
export const sourceLooks = Prec.lowest(ViewPlugin.define((view) => ({
  drawn: drawn(view),
  update(u) {
    if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.drawn = drawn(u.view)
  },
}), { decorations: (p) => p.drawn }))
