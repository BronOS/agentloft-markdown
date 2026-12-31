// The two brackets that belong together have a box around them only in code. In prose the caret is beside a bracket all the time, of a link
// for one, and a box there says nothing.

import * as sdk from '/sdk/1/editor.js'

const { bracketMatching, syntaxTree } = sdk.language
const { Decoration } = sdk.view

const CODE = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'CommentBlock', 'ProcessingInstructionBlock'])

/** @param {import('./live/lines.js').State} state @param {number} pos */
export function inCode(state, pos) {
  /** @type {import('./live/lines.js').Node | null} */
  let node = syntaxTree(state).resolveInner(pos, 1)
  // Code has a tree of its own in the one of the text, and the way up leads out of it.
  while (node !== null && !CODE.has(node.name)) node = node.parent
  return node !== null
}

const [pair, alone] = ['cm-matchingBracket', 'cm-nonmatchingBracket'].map((name) => Decoration.mark({ class: name }))

/** The SDK's editor has the rest of it. */
export const brackets = bracketMatching({
  renderMatch({ start, end, matched }, state) {
    const mark = matched ? pair : alone
    if (mark === undefined || !inCode(state, start.from)) return []
    return [start, ...(end ? [end] : [])].map(({ from, to }) => mark.range(from, to))
  },
})
