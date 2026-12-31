// The headings of a document and the parts under them, which can be folded away. A folded part is remembered by its heading alone: where
// it ends is read from the text each time, so that what is folded is always the whole part and nothing else.

import * as sdk from '/sdk/1/editor.js'
import { propertiesEnd } from './lines.js'

const { StateEffect, StateField, Transaction } = sdk.state
const { Decoration, EditorView, WidgetType, keymap } = sdk.view
const { forceParsing, syntaxTree } = sdk.language

/** @typedef {import('./lines.js').State} State */
/** @typedef {import('./lines.js').Node} Node */
/** @typedef {import('./lines.js').View} View */
/**
 * @typedef {object} Heading
 * @property {number} level
 * @property {number} at the start of its line
 * @property {number} words where its words begin
 * @property {number} end where they end: what follows can be folded
 */

/** How long one may wait for the whole text to be read, in milliseconds. */
const WAIT = 500

/** What this node is a heading of; null when it is none, or not yet. @param {State} state @param {Node} node @returns {Heading | null} */
function headingOf({ doc }, node) {
  const { name, from, to } = node
  if (name.startsWith('ATXHeading')) {
    const line = doc.lineAt(from)
    const mark = /^#+[ \t]+/.exec(line.text.slice(from - line.from))
    return mark === null ? null : { level: Number(name.slice(10)), at: line.from, words: from + mark[0].length, end: line.to }
  }
  if (!name.startsWith('SetextHeading')) return null
  const mark = node.lastChild
  if (mark === null || mark.to - mark.from < 3) return null
  return { level: Number(name.slice(13)), at: doc.lineAt(from).from, words: from, end: doc.lineAt(to).from - 1 }
}

/** The document's own headings: one in a quote or a list has no part under it. @param {State} state */
export function headings(state) {
  const top = propertiesEnd(state)
  /** @type {Heading[]} */
  const out = []
  const c = syntaxTree(state).cursor()
  if (!c.firstChild()) return out
  do {
    const h = c.from >= top && c.name.includes('Heading') ? headingOf(state, c.node) : null
    if (h !== null) out.push(h)
  } while (c.nextSibling())
  return out
}

/** The words of a heading as one reads them. @param {State} state @param {Heading} heading */
export function wordsOf(state, { words, end }) {
  let out = ''
  let at = words
  syntaxTree(state).iterate({
    from: words,
    to: end,
    enter({ name, from, to }) {
      if (from < at || !(name.endsWith('Mark') || name === 'URL' || name === 'LinkTitle' || name === 'Escape')) return
      // An address that stands for itself is its own words.
      if (name === 'URL' && state.sliceDoc(from - 1, from) !== '(') return
      out += state.sliceDoc(at, from)
      at = name === 'Escape' ? from + 1 : to
    },
  })
  return (out + state.sliceDoc(Math.min(at, end), end)).replace(/\s+/g, ' ').trim()
}

/** There is something under this heading. @param {State} state @param {Node} node */
function hasPart(state, node) {
  const [heading, next] = [headingOf(state, node), node.nextSibling]
  if (heading === null || next === null || node.parent?.name !== 'Document') return false
  const after = headingOf(state, next)
  return after === null || after.level > heading.level
}

/** The button beside the heading that begins on this line; none when nothing is under it. @param {State} state @param {number} at */
export function drawFold(state, at) {
  const node = at < propertiesEnd(state) ? null : syntaxTree(state).topNode.childAfter(at)
  const here = node !== null && node.name.includes('Heading') && headingOf(state, node)?.at === at && hasPart(state, node)
  if (!here) return []
  const widget = new Fold(isFolded(state, at), !state.facet(EditorView.editable))
  return [Decoration.widget({ widget, side: -1 }).range(at)]
}

/** A part that is folded: the line of its heading begins at `at`. @typedef {{ at: number, from: number, to: number }} Part */

/**
 * The part under the heading whose line begins at `at`.
 * @param {State} state @param {number} at @param {Part | null} was where it was: a long text is not read to its end yet
 * @returns {Part | null}
 */
function partAt(state, at, was) {
  const tree = syntaxTree(state)
  if (tree.length <= at && tree.length < state.doc.length) return was
  const node = at < propertiesEnd(state) ? null : tree.topNode.childAfter(at)
  const heading = node === null ? null : headingOf(state, node)
  if (node === null || heading === null || heading.at !== at) return null
  let to = -1
  for (let n = node.nextSibling; n !== null && to < 0; n = n.nextSibling) {
    const next = n.name.includes('Heading') ? headingOf(state, n) : null
    if (next !== null && next.level <= heading.level) to = next.at - 1
  }
  if (to < 0) to = tree.length < state.doc.length && was !== null ? was.to : state.doc.length
  return heading.end < to ? { at, from: heading.end, to } : null
}

/**
 * Folds the part under the heading whose line begins at `at`, or shows it again.
 * @type {import('/sdk/1/editor.js').state.StateEffectType<{ at: number, on: boolean }>}
 */
const setFold = StateEffect.define({ map: ({ at, on }, changes) => ({ at: changes.mapPos(at, 1), on }) })

/** @typedef {{ parts: readonly Part[], drawn: import('/sdk/1/editor.js').view.DecorationSet }} Folds */

/** @param {readonly Part[]} parts @returns {Folds} */
const folds = (parts) => ({
  parts, drawn: Decoration.set(parts.map(({ at, from, to }) => Decoration.replace({ widget: new More(at) }).range(from, to)), true),
})

/**
 * What is folded. It is kept while the text is shown as Source, where nothing of it is drawn.
 * @type {import('/sdk/1/editor.js').state.StateField<Folds>}
 */
export const folded = StateField.define({
  create: () => folds([]),
  update(was, tr) {
    const asked = tr.effects.filter((e) => e.is(setFold))
    if (was.parts.length === 0 && asked.length === 0) return was
    const read = syntaxTree(tr.startState) !== syntaxTree(tr.state)
    if (!tr.docChanged && !tr.selection && !read && asked.length === 0) return was
    let parts = [...was.parts]
    if (tr.docChanged) {
      // What the person changes in a folded part, or at its very end, they want to see. What another program writes there stays folded.
      if (tr.annotation(Transaction.addToHistory) !== false) {
        tr.changes.iterChangedRanges((a, b) => { parts = parts.filter(({ from, to }) => b <= from || a > to) })
      }
      parts = parts.map(({ at, from, to }) => ({
        at: tr.newDoc.lineAt(tr.changes.mapPos(at, 1)).from, from: tr.changes.mapPos(from, -1), to: tr.changes.mapPos(to, 1),
      }))
    }
    for (const { value: { at, on } } of asked) {
      parts = parts.filter((p) => p.at !== at)
      if (on) parts.push({ at, from: at, to: at })
    }
    if (tr.docChanged || read || asked.length > 0) {
      parts = parts.map((p) => partAt(tr.state, p.at, p.from < p.to ? p : null)).filter((p) => p !== null)
    }
    // Who goes into a part sees it: with the find bar, with the outline, to a line.
    const ends = tr.state.selection.ranges.flatMap((r) => [r.anchor, r.head])
    parts = parts.filter(({ from, to }) => !ends.some((pos) => pos > from && pos < to))
    const same = !tr.docChanged && parts.length === was.parts.length && parts.every((p, i) => {
      const old = was.parts[i]
      return old !== undefined && p.at === old.at && p.from === old.from && p.to === old.to
    })
    return same ? was : folds(parts)
  },
})

/** @param {State} state @param {number} at */
export const isFolded = (state, at) => state.field(folded, false)?.parts.some((p) => p.at === at) ?? false

/** This line is in a folded part. @param {State} state @param {number} from where it begins */
export const isAway = (state, from) => state.field(folded, false)?.parts.some((p) => from > p.from && from <= p.to) ?? false

/** @param {View} view @param {number} at the start of the heading's line @param {boolean} on */
export function fold(view, at, on) {
  // A part ends where the next heading begins, which may not be read yet.
  if (on) forceParsing(view, view.state.doc.length, WAIT)
  const part = on ? partAt(view.state, at, null) : null
  if (on && part === null) return false
  const { from, to } = view.state.selection.main
  const inside = part !== null && to > part.from && from <= part.to
  view.dispatch({ effects: setFold.of({ at, on }), ...(inside ? { selection: { anchor: part.from } } : {}) })
  return true
}

/** A button in the text that leaves the keys where they are. @param {string} name @param {string} words @param {() => void} press */
function button(name, words, press) {
  const out = document.createElement('button')
  out.type = 'button'
  out.className = name
  out.setAttribute('aria-label', words)
  out.addEventListener('mousedown', (e) => e.preventDefault())
  out.addEventListener('click', press)
  return out
}

/** Beside a heading: folds what is under it. */
class Fold extends WidgetType {
  /** @param {boolean} on @param {boolean} stop Tab stops here: where there is no caret to fold with */
  constructor(on, stop) {
    super()
    this.is = { on, stop }
  }

  /** @param {Fold} other @override */
  eq(other) {
    return this.is.on === other.is.on && this.is.stop === other.is.stop
  }

  /** @param {View} view @override */
  toDOM(view) {
    const out = button('md-fold al-ghost al-icon', 'Fold this part', () => {
      const { from } = view.state.doc.lineAt(view.posAtDOM(out))
      fold(view, from, !isFolded(view.state, from))
    })
    out.title = 'Fold'
    const NS = 'http://www.w3.org/2000/svg'
    const [svg, path] = [document.createElementNS(NS, 'svg'), document.createElementNS(NS, 'path')]
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('aria-hidden', 'true')
    path.setAttribute('d', 'M6 9l6 6 6-6')
    svg.append(path)
    out.append(svg)
    this.updateDOM(out)
    return out
  }

  /** The same button stays, and with it the keys. @param {HTMLElement} out @override */
  updateDOM(out) {
    out.setAttribute('aria-expanded', String(!this.is.on))
    out.tabIndex = this.is.stop ? 0 : -1
    return true
  }
}

/** In place of a folded part. */
class More extends WidgetType {
  /** @param {number} at */
  constructor(at) {
    super()
    this.at = at
  }

  /** @param {More} other @override */
  eq(other) {
    return this.at === other.at
  }

  /** @param {View} view @override */
  toDOM(view) {
    const out = button('md-more', 'Show this part', () => fold(view, this.at, false))
    out.title = 'Show this part'
    out.textContent = '…'
    out.tabIndex = -1
    return out
  }
}

/** The part that the caret is in is folded, or shown again. @param {boolean} on @returns {(view: View) => boolean} */
const foldHere = (on) => (view) => {
  const { head } = view.state.selection.main
  const at = headings(view.state).findLast((h) => h.at <= head)?.at
  return at !== undefined && isFolded(view.state, at) !== on && fold(view, at, on)
}

/** Folding where the text is drawn. The keys are CodeMirror's own for it. */
export const folding = [
  EditorView.decorations.compute([folded], (state) => state.field(folded).drawn),
  keymap.of([
    { key: 'Ctrl-Shift-[', mac: 'Cmd-Alt-[', run: foldHere(true) },
    { key: 'Ctrl-Shift-]', mac: 'Cmd-Alt-]', run: foldHere(false) },
  ]),
]
