// What is drawn inside a line: bold, italic, strikethrough, code, links and pictures. Their marks are away until the caret or the
// selection touches the piece.

import * as sdk from '/sdk/1/editor.js'
import { RAW } from './blocks.js'
import { propertiesEnd } from './lines.js'
import { addressOf } from './refs.js'
import { meaningOf, says } from '../links.js'
import { Picture } from '../pictures.js'
import { isGone } from '../there.js'

const { Decoration, EditorView } = sdk.view
const { syntaxTree } = sdk.language

/** @typedef {import('./lines.js').State} State */
/** @typedef {import('./lines.js').Node} Node */
/** @typedef {import('./lines.js').Drawn} Drawn */
/** @typedef {import('./lines.js').Touched} Touched */
/**
 * How a piece looks: the part that `name` is for, and the marks, which are hidden.
 * @typedef {object} Piece
 * @property {string} name
 * @property {number} from
 * @property {number} to
 * @property {[number, number][]} marks
 * @property {Record<string, string>} [attributes]
 * @property {Picture} [picture] stands after the piece
 */
/**
 * What draws a piece, by its name in the parser's tree. Null: it stays as it is written.
 * @typedef {Record<string, (node: Node, state: State) => Piece | null>} Pieces
 */

/** A mark at each end, and `name` for what is between them. @param {string} name @returns {(node: Node) => Piece | null} */
const between = (name) => ({ firstChild: a, lastChild: b, from, to }) =>
  a === null || b === null || a.to >= b.from ? null : { name, from: a.to, to: b.from, marks: [[from, a.to], [b.from, to]] }

/** Where a link goes; null when it goes nowhere, and then it stays as it is written. @param {State} state @param {Node} node */
function goes(state, node) {
  const address = addressOf(state, node)
  const to = address && meaningOf(address.text, address.bare)
  if (!to) return null
  const gone = isGone(state, to)
  return {
    name: gone ? 'md-link md-gone' : 'md-link',
    // The real address, whatever the words say. Tab stops at a link where there is no caret to go there with.
    attributes: { title: says(to, gone), role: 'link', ...(state.facet(EditorView.editable) ? {} : { tabindex: '0' }) },
  }
}

/** What stands before the words of a line. */
const START = /^(?:[ \t>]|[-+*][ \t]|\d{1,9}[.)][ \t]|\[[ xX]\][ \t])*$/
/** This part is all that its line says. @param {State} state @param {{ from: number, to: number }} part */
function isAlone({ doc }, { from, to }) {
  const line = doc.lineAt(from)
  return START.test(line.text.slice(0, from - line.from)) && !/\S/.test(line.text.slice(to - line.from))
}

/** @type {Pieces} */
const PIECES = {
  StrongEmphasis: between('md-bold'),
  Emphasis: between('md-italic'),
  Strikethrough: between('md-struck'),
  InlineCode({ firstChild: a, lastChild: b, from, to }, state) {
    if (a === null || b === null || a.to >= b.from) return null
    const words = state.sliceDoc(a.to, b.from)
    // A space at both ends is there to keep a backtick from the marks.
    const room = /^\s.*\S.*\s$/s.test(words) ? 1 : 0
    return { name: 'md-code', from, to, marks: [[from, a.to + room], [b.from - room, to]] }
  },
  Autolink(node, state) {
    const [is, to] = [between('')(node), goes(state, node)]
    return is && to && { ...is, ...to }
  },
  URL(node, state) {
    const to = goes(state, node)
    return to && { ...to, from: node.from, to: node.to, marks: [] }
  },
  Link(node, state) {
    const [open, close] = node.getChildren('LinkMark')
    const to = goes(state, node)
    if (!to || open === undefined || close === undefined || !/\S/.test(state.sliceDoc(open.to, close.from))) return null
    const image = open.nextSibling
    const only = image?.name === 'Image' && image.from === open.to && image.to === close.from
    // A picture that is a link is no words to underline, and it knows of its link itself.
    return { ...(only ? { name: '' } : to), from: open.to, to: close.from, marks: [[node.from, open.to], [close.from, node.to]] }
  },
  Image(node, state) {
    const [open, close] = node.getChildren('LinkMark')
    const address = addressOf(state, node)
    const to = address && meaningOf(address.text)
    if (!open || !close || (to?.kind !== 'web' && (to?.kind !== 'file' || to.folder))) return null
    const { from, to: end, parent } = node
    const link = parent?.name === 'Link' ? goes(state, parent) : null
    const alone = isAlone(state, link !== null && parent !== null ? parent : node)
    const is = { alone, linked: link?.attributes.title ?? '', stop: !state.facet(EditorView.editable) }
    const picture = new Picture(to, state.sliceDoc(open.to, close.from).replace(/\s+/g, ' ').trim(), is)
    // In two parts, so that the places at both sides are outside of it.
    return { name: '', from, to: end, marks: [[from, close.from], [close.from, end]], picture }
  },
  Escape: ({ from, to }) => ({ name: '', from, to, marks: [[from, from + 1]] }),
}

/**
 * The outer edge of the pieces that end at `pos` (`side` 1) or begin there (-1), when nothing but their hidden marks is on the way: in
 * `**bold|**` the place after the last `*`. `pos` itself when there are none. `within`: `pos` is between the characters of a mark.
 * @param {State} state @param {number} pos @param {-1 | 1} side @param {(from: number, to: number) => boolean} hidden
 */
export function outside(state, pos, side, hidden) {
  const start = pos
  /** @type {Piece[]} */
  const around = []
  syntaxTree(state).iterate({
    from: pos,
    to: pos,
    enter(n) {
      if (RAW.has(n.name)) return false
      const piece = Object.hasOwn(PIECES, n.name) ? PIECES[n.name]?.(n.node, state) : null
      if (piece && hidden(n.from, n.to)) around.push(piece)
      return true
    },
  })
  let within = false
  // From the inside out.
  for (const { marks } of around.reverse()) {
    const [a, b] = marks.at(side > 0 ? -1 : 0) ?? [-1, -1]
    if (side > 0 && a <= pos && pos < b) pos = b
    if (side < 0 && a < pos && pos <= b) pos = a
    within ||= a < start && start < b
  }
  return { pos, within }
}

/**
 * The pieces between `from` and `to`.
 * @param {State} state @param {number} from @param {number} to @param {Touched} touched
 * @param {(what: string, draw: () => Drawn[]) => Drawn[]} attempt draws one piece, or nothing of it when that fails
 * @param {Pieces} pieces
 * @returns {Drawn[]}
 */
export function drawMarks(state, from, to, touched, attempt, pieces = PIECES) {
  const { doc } = state
  const top = propertiesEnd(state)
  /** @type {Drawn[]} */
  const out = []
  syntaxTree(state).iterate({
    from,
    to,
    enter(n) {
      if (RAW.has(n.name)) return false
      const make = Object.hasOwn(pieces, n.name) ? pieces[n.name] : undefined
      if (make === undefined || n.from < top) return true
      out.push(...attempt(n.name, () => {
        const piece = make(n.node, state)
        // A mark that goes over the end of a line would leave the rest of its line behind.
        if (piece === null || piece.marks.some(([a, b]) => b > doc.lineAt(a).to)) return []
        const on = touched(n.from, n.to)
        // Hidden and still there: with something else in its place the words beside it could part at the end of a line.
        const drawn = piece.marks.map(([a, b]) => Decoration.mark({ class: on ? 'md-mark' : 'md-off' }).range(a, b))
        // Hidden letters are not quite without width (`doc.css`), and an address has many: but for its last one they are.
        if (!on) for (const [a, b] of piece.marks) if (b - a > 4) drawn.push(Decoration.mark({ class: 'md-none' }).range(a, b - 1))
        if (piece.picture) {
          drawn.push(Decoration.widget({ widget: piece.picture, side: 1 }).range(piece.to))
          if (piece.picture.is.alone) drawn.push(Decoration.line({ class: 'md-pic' }).range(doc.lineAt(piece.from).from))
        }
        if (piece.name === '') return drawn
        const look = Decoration.mark({ class: on ? `${piece.name} md-on` : piece.name, attributes: piece.attributes ?? {} })
        for (let a = piece.from; a < piece.to;) {
          const line = doc.lineAt(a)
          // The marks at the start of a further line, of a quote for one, are not the piece's.
          const start = a === piece.from ? a : a + /** @type {RegExpExecArray} */ (/^[\s>]*/.exec(line.text))[0].length
          const end = Math.min(piece.to, line.to)
          if (start < end) drawn.push(look.range(start, end))
          a = line.to + 1
        }
        return drawn
      }))
      // What the words of a picture are written with is not drawn anywhere.
      return n.name !== 'Image'
    },
  })
  return out
}
