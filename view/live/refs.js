// Where the address of a link or a picture stands: in it, or on a line of its own anywhere in the document (`[id]: address`).

import * as sdk from '/sdk/1/editor.js'
import { RAW } from './blocks.js'

const { StateField } = sdk.state
const { syntaxTree } = sdk.language

/** @typedef {import('./lines.js').State} State */
/** @typedef {import('./lines.js').Node} Node */
/** An address as it is written, and its place. `bare`: it stands in the text by itself. */
/** @typedef {{ text: string, from: number, to: number, bare: boolean }} Address */
/** A line that looks as if it says where `id` goes, from its `[` on. Only the parser knows: it may be a line of code. */
/** @typedef {{ id: string, at: number }} Ref */

const REF = /^([\s>*+-]*(?:\d+[.)]\s+)?)\[((?:[^[\]\\]|\\.)+)\]:[ \t]*(<[^<>]*>|[^\s<]\S*)?/

const idOf = (/** @type {string} */ words) => words.trim().replace(/\s+/g, ' ').toLowerCase()

/** @param {import('/sdk/1/editor.js').state.Text} doc @param {number} from the start of a line @param {number} to the end of one */
function refsIn(doc, from, to) {
  /** @type {Ref[]} */
  const out = []
  let at = from
  for (const text of doc.iterRange(from, to)) {
    // A line's end comes by itself.
    if (text !== '\n' && text.includes(']:')) {
      const [, before = '', id = ''] = REF.exec(text) ?? []
      // `[^1]:` is a note at the foot of the page, whatever its first word is.
      if (id !== '' && !id.startsWith('^')) out.push({ id: idOf(id), at: at + before.length })
    }
    at += text.length
  }
  return out
}

/**
 * All such lines, in their order. A key reads only the lines again that it changed: they may be anywhere in a long document.
 * @type {import('/sdk/1/editor.js').state.StateField<readonly Ref[]>}
 */
export const refs = StateField.define({
  create: ({ doc }) => refsIn(doc, 0, doc.length),
  update(was, tr) {
    if (!tr.docChanged) return was
    const { doc } = tr.startState
    let kept = was
    /** @type {Ref[]} */
    const found = []
    tr.changes.iterChangedRanges((a, b, c, d) => {
      const [from, to] = [doc.lineAt(a).from, doc.lineAt(b).to]
      kept = kept.filter(({ at }) => at < from || at > to)
      found.push(...refsIn(tr.newDoc, tr.newDoc.lineAt(c).from, tr.newDoc.lineAt(d).to))
    })
    const moved = kept.map(({ id, at }) => ({ id, at: tr.changes.mapPos(at, 1) }))
    // By their places: a line with two changes was read twice.
    return found.length === 0 ? moved
      : [...new Map([...moved, ...found].map((r) => [r.at, r])).values()].toSorted((x, y) => x.at - y.at)
  },
})

/** Where `[id]` goes: the first line that says it counts. @param {State} state @param {string} words @returns {Address | null} */
function lookUp(state, words) {
  const id = idOf(words)
  const tree = syntaxTree(state)
  for (const ref of state.field(refs, false) ?? []) {
    if (ref.id !== id) continue
    if (tree.length <= ref.at && tree.length < state.doc.length) {
      // Such lines are mostly at the end, and the parser may never come there in a long document.
      const line = state.doc.lineAt(ref.at)
      const [all = '', , , text] = REF.exec(line.text) ?? []
      const to = line.from + all.length
      if (text !== undefined) return { text, from: to - text.length, to, bare: false }
      continue
    }
    let node = /** @type {Node | null} */ (tree.resolveInner(ref.at, 1))
    while (node !== null && node.name !== 'LinkReference') node = node.parent
    const url = node?.getChild('URL')
    if (url) return { text: state.sliceDoc(url.from, url.to), from: url.from, to: url.to, bare: false }
  }
  return null
}

/**
 * The address of a link, a picture, or one that stands by itself; null when the node is none of them, or has none.
 * @param {State} state @param {Node} node @returns {Address | null}
 */
export function addressOf(state, node) {
  /** @param {Node | null | undefined} url @param {boolean} bare @returns {Address | null} */
  const at = (url, bare) => (url ? { text: state.sliceDoc(url.from, url.to), from: url.from, to: url.to, bare } : null)
  if (node.name === 'URL' || node.name === 'Autolink') {
    // Among the words of a link it is words, and one click has one address: `[https://one.example](https://other.example)`.
    // The parser takes any brackets for a link, also `[see https://one.example]`, which goes nowhere itself.
    for (let n = node.parent; n !== null; n = n.parent) {
      if (/^(?:Image|Autolink|LinkReference)$/.test(n.name) || (n.name === 'Link' && addressOf(state, n) !== null)) return null
    }
    return at(node.name === 'URL' ? node : node.getChild('URL'), true)
  }
  if (node.name !== 'Link' && node.name !== 'Image') return null
  const [open, close, paren] = node.getChildren('LinkMark')
  if (open === undefined || close === undefined) return null
  // And so not the first address in it, but the one after the words.
  if (paren !== undefined) return at(node.getChildren('URL').find((u) => u.from >= paren.to), false)
  const label = node.getChild('LinkLabel')
  const id = label === null ? '' : state.sliceDoc(label.from + 1, label.to - 1)
  return lookUp(state, id.trim() === '' ? state.sliceDoc(open.to, close.from) : id)
}

/**
 * The link at `pos`, on this side of it: all of it with its marks, and its address; or the picture there (`shows`), when it is no link.
 * @param {State} state @param {number} pos @param {-1 | 1} side
 */
export function linkAt(state, pos, side) {
  let found = null
  for (let n = /** @type {Node | null} */ (syntaxTree(state).resolveInner(pos, side)); n !== null; n = n.parent) {
    if (RAW.has(n.name) && n.name !== 'Table') return null
    const address = addressOf(state, n)
    if (address !== null) found = { from: n.from, to: n.to, address, shows: n.name === 'Image' }
  }
  return found
}
