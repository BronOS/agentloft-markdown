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
/** The same whose name goes on in the next line. */
const OPEN = /^([\s>*+-]*(?:\d+[.)]\s+)?)\[((?:[^[\]\\]|\\.)*\\?)$/
const REST = /^((?:[^[\]\\]|\\.)*)\]:[ \t]*(<[^<>]*>|[^\s<]\S*)?/
/** What quotes put before a line. */
const QUOTES = /^[ \t]*(?:>[ \t]?)*/
/** The parser reads a name no further, in letters. */
const LONG = 1000

const idOf = (/** @type {string} */ words) => words.trim().replace(/\n[ \t]*(?:>[ \t]?)*/g, ' ').replace(/\s+/g, ' ').toLowerCase()

/**
 * What the line that begins at `from` says of an id, and the address when it is on the line where the id ends.
 * @param {import('/sdk/1/editor.js').state.Text} doc @param {number} from @param {string} text the line
 * @returns {{ ref: Ref, url: Address | null } | null}
 */
function refOn(doc, from, text) {
  if (!text.includes('[')) return null
  /** @param {string} before @param {string} id @param {string | undefined} url @param {number} end */
  const found = (before, id, url, end) => {
    // `[^1]:` is a note at the foot of the page, whatever its first word is.
    if (idOf(id) === '' || id.startsWith('^')) return null
    const address = url === undefined ? null : { text: url, from: end - url.length, to: end, bare: false }
    return { ref: { id: idOf(id), at: from + before.length }, url: address }
  }
  const one = REF.exec(text)
  if (one !== null) return found(one[1] ?? '', one[2] ?? '', one[3], from + one[0].length)
  const open = OPEN.exec(text)
  if (open === null) return null
  let id = open[2] ?? ''
  for (let end = from + text.length; end < doc.length && id.length < LONG;) {
    const line = doc.lineAt(end + 1)
    const lead = QUOTES.exec(line.text)?.[0].length ?? 0
    const words = line.text.slice(lead)
    if (words === '') return null
    const last = REST.exec(words)
    if (last !== null) return found(open[1] ?? '', `${id}\n${last[1]}`, last[2], line.from + lead + last[0].length)
    if (/^(?:[^[\]\\]|\\.)*\\?$/.exec(words) === null) return null
    id += `\n${words}`
    end = line.to
  }
  return null
}

/** @param {import('/sdk/1/editor.js').state.Text} doc @param {number} from the start of a line @param {number} to the end of one */
function refsIn(doc, from, to) {
  /** @type {Ref[]} */
  const out = []
  let at = from
  for (const text of doc.iterRange(from, to)) {
    // A line's end comes by itself.
    const found = text === '\n' ? null : refOn(doc, at, text)
    if (found !== null) out.push(found.ref)
    at += text.length
  }
  return out
}

/**
 * Where a name can begin that goes on at `pos`: some lines before it, up to an empty one.
 * @param {import('/sdk/1/editor.js').state.Text} doc @param {number} pos
 */
function startOf(doc, pos) {
  let line = doc.lineAt(pos)
  while (line.from > 0 && pos - line.from < LONG) {
    const above = doc.lineAt(line.from - 1)
    if (!/[^\s>]/.test(above.text)) break
    line = above
  }
  return line.from
}

/**
 * All such lines, in their order. A key reads only the lines again that it changed: they may be anywhere in a long document.
 * @type {import('/sdk/1/editor.js').state.StateField<readonly Ref[]>}
 */
export const refs = StateField.define({
  create: ({ doc }) => refsIn(doc, 0, doc.length),
  update(was, tr) {
    if (!tr.docChanged) return was
    const [{ doc }, { newDoc, changes }] = [tr.startState, tr]
    /** What is read again, in the text of before and in the new one. @type {{ from: number, to: number, a: number, b: number }[]} */
    const parts = []
    changes.iterChangedRanges((a, b, c, d) => {
      const [from, to] = [startOf(doc, a), doc.lineAt(b).to]
      const first = Math.min(startOf(newDoc, c), newDoc.lineAt(changes.mapPos(from, -1)).from)
      parts.push({ from, to, a: first, b: Math.max(newDoc.lineAt(d).to, newDoc.lineAt(changes.mapPos(to, 1)).to) })
    })
    /** By their places: of two changes near each other some lines are read twice. @type {Map<number, Ref>} */
    const all = new Map()
    for (const { id, at } of was) {
      if (parts.some((p) => at >= p.from && at <= p.to)) continue
      const now = changes.mapPos(at, 1)
      if (!parts.some((p) => now >= p.a && now <= p.b)) all.set(now, { id, at: now })
    }
    const kept = all.size
    for (const { a, b } of parts) for (const ref of refsIn(newDoc, a, b)) all.set(ref.at, ref)
    const list = [...all.values()]
    return all.size === kept ? list : list.toSorted((x, y) => x.at - y.at)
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
      const { url } = refOn(state.doc, line.from, line.text) ?? {}
      if (url) return url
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
