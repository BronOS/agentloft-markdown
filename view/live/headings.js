// The headings of a document and the parts under them, which can be folded away. A folded part is remembered by its heading alone: where
// it ends is read from the text each time, so that what is folded is always the whole part and nothing else.

import * as sdk from '/sdk/1/editor.js'
import { propertiesEnd } from './lines.js'
import { headingAfter } from '../held.js'
import { notes, numbersIn, shownNote } from '../notes.js'

const { Annotation, ChangeSet, EditorSelection, EditorState, StateEffect, StateField, Transaction } = sdk.state
const { Decoration, Direction, EditorView, WidgetType, keymap } = sdk.view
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

/** In the order of the text, and of two that end together the outer one first: that is the one that is seen. */
/** @typedef {{ parts: readonly Part[] }} Folds */

/** The `…` in place of each folded part, with the numbers of the notes in it. @param {State} state */
const drawFolds = (state) => Decoration.set(state.field(folded).parts.map(({ at, from, to }) =>
  Decoration.replace({ widget: new More(at, numbersIn(state, from, to)) }).range(from, to)), true)

/**
 * What is folded. It is kept while the text is shown as Source, where nothing of it is drawn.
 * @type {import('/sdk/1/editor.js').state.StateField<Folds>}
 */
export const folded = StateField.define({
  create: () => /** @type {Folds} */ ({ parts: [] }),
  update(was, tr) {
    const asked = tr.effects.filter((e) => e.is(setFold))
    if (was.parts.length === 0 && asked.length === 0) return was
    const read = syntaxTree(tr.startState) !== syntaxTree(tr.state)
    const note = shownNote(tr)
    if (!tr.docChanged && !tr.selection && !read && asked.length === 0 && note === null) return was
    let parts = [...was.parts]
    if (tr.docChanged) {
      // What the person changes in a folded part, or at its very end, they want to see. What another program writes there stays folded.
      if (tr.annotation(Transaction.addToHistory) !== false) {
        tr.changes.iterChangedRanges((a, b) => { parts = parts.filter(({ from, to }) => b <= from || a > to) })
      }
      // Another program may take a part away, and at its place is then the next one, which nobody folded.
      const other = tr.annotation(Transaction.addToHistory) === false
      const since = { was: tr.startState.doc, changes: tr.changes }
      parts = parts.flatMap(({ at, from, to }) => {
        const mapped = tr.newDoc.lineAt(tr.changes.mapPos(at, 1)).from
        const now = other ? headingAfter(since, tr.newDoc, at) : mapped
        if (now === null) return []
        // Where it ends is read again as soon as the text is.
        if (now === mapped) return [{ at: now, from: tr.changes.mapPos(from, -1), to: tr.changes.mapPos(to, 1) }]
        return [{ at: now, from: now + from - at, to: tr.newDoc.lineAt(Math.min(now + to - at, tr.newDoc.length)).to }]
      })
    }
    for (const { value: { at, on } } of asked) {
      parts = parts.filter((p) => p.at !== at)
      if (on) parts.push({ at, from: at, to: at })
    }
    if (tr.docChanged || read || asked.length > 0) {
      parts = parts.map((p) => partAt(tr.state, p.at, p.from < p.to ? p : null)).filter((p) => p !== null)
    }
    // Who goes into a part sees it: with the find bar, with the outline, to a line, to a note.
    const ends = tr.state.selection.ranges.flatMap((r) => [r.anchor, r.head])
    if (note !== null) ends.push(note.from)
    parts = parts.filter(({ from, to }) => !ends.some((pos) => pos > from && pos < to)).toSorted((a, b) => a.from - b.from)
    const same = !tr.docChanged && parts.length === was.parts.length && parts.every((p, i) => {
      const old = was.parts[i]
      return old !== undefined && p.at === old.at && p.from === old.from && p.to === old.to
    })
    return same ? was : { parts }
  },
})

/** @param {State} state @param {number} at */
export const isFolded = (state, at) => state.field(folded, false)?.parts.some((p) => p.at === at) ?? false

/** This line is in a folded part. @param {State} state @param {number} from where it begins */
export const isAway = (state, from) => state.field(folded, false)?.parts.some((p) => from > p.from && from <= p.to) ?? false

/** The `…` of a folded part is right after `pos`. @param {State} state @param {number} pos */
export const besideFold = (state, pos) => state.field(folded, false)?.parts.some((p) => p.from === pos) ?? false

/** Where a heading that one goes to comes to stand, from the top: below the switch, which lies over the text. */
export const TOP = 46

/** Goes to a heading, also in a folded part, which is shown. The keys come along. @param {View} view @param {Heading} heading */
export function goTo(view, heading) {
  view.focus()
  const effects = EditorView.scrollIntoView(heading.words, { y: 'start', yMargin: TOP })
  view.dispatch({ selection: { anchor: heading.words }, effects })
}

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
  /** @param {number} at @param {readonly number[]} notes the numbers of those that are in it */
  constructor(at, notes) {
    super()
    this.at = at
    this.notes = notes
  }

  /** @param {More} other @override */
  eq(other) {
    return this.at === other.at && this.notes.join() === other.notes.join()
  }

  /** @param {View} view @override */
  toDOM(view) {
    const { length } = this.notes
    const words = `Show this part${length === 0 ? '' : `, with ${length === 1 ? 'note' : 'notes'} ${this.notes.join(', ')}`}`
    const out = button('md-more', words, () => fold(view, this.at, false))
    out.title = words
    out.textContent = '…'
    for (const n of this.notes) {
      const number = document.createElement('span')
      // As those beside the lines, which the SDK's editor draws.
      number.className = 'al-num md-num'
      number.textContent = String(n)
      out.append(number)
    }
    out.tabIndex = -1
    return out
  }
}

/** The part that the caret is in is folded, or shown again. @param {boolean} on @returns {(view: View) => boolean} */
const foldHere = (on) => (view) => {
  const { head } = view.state.selection.main
  // Of a part that is folded one sees the heading alone, and none of those in it.
  const seen = view.state.field(folded).parts.find((p) => p.at <= head && head <= p.to)
  const at = seen?.at ?? headings(view.state).findLast((h) => h.at <= head)?.at
  return at !== undefined && isFolded(view.state, at) !== on && fold(view, at, on)
}

/** All up to the end of the text is meant, with what is folded there. @type {import('/sdk/1/editor.js').state.AnnotationType<boolean>} */
const whole = Annotation.define()

/** Selects to the end of the text, `all` of it or from the caret on. @param {boolean} all @returns {(view: View) => boolean} */
const toTheEnd = (all) => (view) => {
  const { state } = view
  const { length } = state.doc
  if (!state.field(folded).parts.some((p) => p.to === length)) return false
  const selection = { anchor: all ? 0 : state.selection.main.anchor, head: length }
  view.dispatch({ selection, scrollIntoView: !all, annotations: whole.of(true), userEvent: 'select' })
  return true
}

/**
 * The end of a folded part and the end of its heading's words are one place on the screen, on the two sides of the `…`. The caret is always
 * at the words: what is typed there belongs to the heading. Only what is selected goes over the `…`, up to the next line. Below the last
 * part there is none: it is selected with all of the text (`toTheEnd`), and by the mouse from a line above it.
 */
const atWords = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection || tr.docChanged || !tr.isUserEvent('select') || tr.isUserEvent('select.search')) return tr
  const { parts } = tr.startState.field(folded)
  const seen = (/** @type {number} */ pos) => parts.find((p) => p.to === pos)?.from ?? pos
  const last = parts.find((p) => p.to === tr.startState.doc.length)
  const all = (/** @type {import('/sdk/1/editor.js').state.SelectionRange} */ r) => last !== undefined && !r.empty && r.to === last.to
    && (tr.annotation(whole) === true || (tr.isUserEvent('select.pointer') ? r.from < last.at : r.from === 0 && last.at > 0))
  const { ranges, mainIndex } = tr.selection
  if (ranges.some(all)) return tr
  if (!ranges.some((r) => seen(r.head) !== r.head || seen(r.anchor) !== r.anchor)) return tr
  return [tr, {
    selection: EditorSelection.create(ranges.map((r) => (r.empty ? EditorSelection.cursor(seen(r.head), r.assoc, undefined, r.goalColumn)
      : EditorSelection.range(seen(r.anchor), seen(r.head), r.goalColumn))), mainIndex),
  }]
})

/** Over the `…` to the next line, which the arrow does not find by itself. @param {'ltr' | 'rtl'} way @param {boolean} select */
const over = (way, select) => (/** @type {View} */ view) => {
  const { state } = view
  const { main, ranges } = state.selection
  const part = state.field(folded).parts.find((p) => p.from === main.head)
  if (part === undefined || ranges.length > 1 || (!select && !main.empty) || part.to >= state.doc.length) return false
  if ((view.textDirectionAt(main.head) === Direction.RTL) !== (way === 'rtl')) return false
  const to = part.to + 1
  const selection = select ? EditorSelection.range(main.anchor, to) : EditorSelection.cursor(to)
  view.dispatch({ selection, scrollIntoView: true, userEvent: 'select' })
  return true
}

/**
 * What deletes to the end of a line, or all of it, means what one sees of the line: a folded part goes only when it is selected. When
 * nothing else would be deleted the part is shown. Typing is watched as well: Safari may take the `…` for a letter of the line, and give
 * the line with that sign in place of all that is hidden.
 */
const spared = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent('delete') || tr.isUserEvent('input'))) return tr
  const { startState: state } = tr
  const chosen = state.selection.ranges
  const parts = state.field(folded).parts.filter(({ from, to }) => !chosen.some((r) => r.from <= from && r.to >= to))
  /** @type {{ from: number, to: number, insert: string }[]} */
  const changes = []
  /** @type {Set<number>} */
  const spares = new Set()
  tr.changes.iterChanges((a, b, _c, _d, inserted) => {
    const inside = parts.filter((p) => p.from >= a && p.to <= b)
    let [from, insert] = [a, inserted.toString()]
    if (inside.length > 0) insert = insert.replaceAll('…', '')
    for (const p of inside) {
      if (p.from < from) continue
      spares.add(p.at)
      if (p.from > from || insert !== '') changes.push({ from, to: p.from, insert })
      from = p.to
      insert = ''
    }
    if (b > from || insert !== '') changes.push({ from, to: b, insert })
  })
  if (spares.size === 0) return tr
  if (changes.length === 0) return { effects: [...spares].map((at) => setFold.of({ at, on: false })) }
  const event = tr.annotation(Transaction.userEvent)
  const made = ChangeSet.of(changes, state.doc.length)
  const [first] = changes
  const caret = first === undefined ? 0 : first.from + first.insert.length
  return { changes: made, selection: { anchor: caret }, scrollIntoView: true, ...(event === undefined ? {} : { userEvent: event }) }
})

/** Three clicks take the line that one sees, without what is folded under it. */
const wholeLine = EditorView.mouseSelectionStyle.of((view, press) => {
  if (press.button !== 0 || press.detail !== 3 || press.shiftKey || press.altKey || press.metaKey || press.ctrlKey) return null
  const pos = view.posAtCoords({ x: press.clientX, y: press.clientY }, false)
  let part = view.state.field(folded).parts.find((p) => p.at <= pos && pos <= p.to)
  if (part === undefined) return null
  return {
    get(now) {
      if (part === undefined) return view.state.selection
      const moved = Math.abs(now.clientX - press.clientX) + Math.abs(now.clientY - press.clientY)
      const to = moved < 4 ? part.from : view.posAtCoords({ x: now.clientX, y: now.clientY }, false)
      return to < part.at ? EditorSelection.single(part.from, to) : EditorSelection.single(part.at, Math.max(to, part.from))
    },
    update(u) {
      if (u.docChanged) part = u.state.field(folded).parts.find((p) => p.at === u.changes.mapPos(part?.at ?? 0, 1))
    },
  }
})

/** Also from a cell of a table in that part. */
export const foldKeys = [
  { key: 'Ctrl-Shift-[', mac: 'Cmd-Alt-[', run: foldHere(true) },
  { key: 'Ctrl-Shift-]', mac: 'Cmd-Alt-]', run: foldHere(false) },
]

/** Folding where the text is drawn. The keys are CodeMirror's own for it. */
export const folding = [
  EditorView.decorations.compute([folded, notes], drawFolds),
  atWords,
  spared,
  wholeLine,
  keymap.of([
    { key: 'ArrowRight', run: over('ltr', false), shift: over('ltr', true) },
    { key: 'ArrowLeft', run: over('rtl', false), shift: over('rtl', true) },
    { mac: 'Ctrl-f', run: over('ltr', false), shift: over('ltr', true) },
    { key: 'Mod-a', run: toTheEnd(true) },
    { key: 'Mod-End', shift: toTheEnd(false) },
    { mac: 'Cmd-ArrowDown', shift: toTheEnd(false) },
    ...foldKeys,
  ]),
]
