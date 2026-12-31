// Draws the text in Live and Reading: decorations over what is on the screen, and nothing else. The text itself never changes here, but for
// a box that the person ticks.

import * as sdk from '/sdk/1/editor.js'
import { corners } from './blocks.js'
import { besideFold, drawFold, folded, folding, isAway } from './headings.js'
import { drawLine, isTicked, propertiesEnd, readLine, tickAt } from './lines.js'
import { atEdges } from './edges.js'
import { drawMarks } from './marks.js'
import { placed } from './placed.js'
import { still } from './still.js'
import { following } from '../follow.js'
import { arrows } from '../pictures.js'
import { drawnTables } from '../tables/cells.js'
import { foundAt } from '../tables/found.js'
import { drawnProperties } from '../properties/drawn.js'
import { asking, heard } from '../there.js'

const { Annotation, EditorSelection, Facet, Prec, StateEffect } = sdk.state
const { Decoration, EditorView, ViewPlugin, keymap } = sdk.view
const { forceParsing, syntaxTree } = sdk.language
const { isolateHistory } = sdk.commands

/** @typedef {import('./lines.js').State} State */
/** @typedef {import('./lines.js').View} View */
/** @typedef {import('./lines.js').Drawn} Drawn */
/** @typedef {{ from: number, to: number }} Part */

/** The marks that show may be others now, though neither the text nor the selection changed. */
const again = StateEffect.define()

/** What fails is told once, not at each key. @type {Set<string>} */
const told = new Set()
/**
 * One piece at a time: what cannot be drawn shows as it is written, and the rest goes on.
 * @param {string} what @param {() => Drawn[]} draw
 */
export function attempt(what, draw) {
  try {
    return draw()
  } catch (e) {
    if (!told.has(what)) console.error(`Markdown: ${what} is shown as it is written`, e)
    told.add(what)
    return []
  }
}

/**
 * All that is drawn in these parts of the text, with the marks shown at `shown`.
 * @param {State} state @param {readonly Part[]} parts @param {readonly Part[]} shown
 */
export function drawn(state, parts, shown) {
  const { doc } = state
  const touched = (/** @type {number} */ from, /** @type {number} */ to) => shown.some((r) => r.from <= to && r.to >= from)
  const top = propertiesEnd(state)
  /** @type {Drawn[]} */
  const out = []
  for (const { from: start, to } of parts) {
    // The properties are drawn as rows (`../properties/`).
    const from = top > 0 ? Math.max(start, top + 1) : start
    if (from > to) continue
    for (let at = doc.lineAt(from).from; at <= to;) {
      const line = doc.lineAt(at)
      const table = foundAt(state, line.from)
      if (table !== null) {
        at = table.to + 1
        continue
      }
      // What is folded has no line of its own on the screen: its last one would give its look to the heading's.
      if (!isAway(state, line.from)) {
        out.push(...attempt('a line', () => drawLine(state, line, touched, canTick(state) ? tick : null)))
        out.push(...attempt('the button to fold', () => drawFold(state, line.from)))
      }
      at = line.to + 1
    }
    out.push(...drawMarks(state, from, to, touched, attempt))
  }
  return Decoration.set(out, true)
}

/**
 * Whether a box can be ticked, though the text may take no typing: so it is in Reading, but never in a file that is read-only.
 * @type {import('/sdk/1/editor.js').state.Facet<boolean, boolean>}
 */
export const ticks = Facet.define({ combine: (all) => all[0] ?? false })
const canTick = (/** @type {State} */ state) => !state.readOnly || state.facet(ticks)
/** This change ticks boxes and does nothing else: the one change that Reading lets through (`modes.js`). */
export const ticked = Annotation.define()

/** @param {View} view @param {{ from: number, to: number, insert: string }[]} changes */
function change(view, changes) {
  view.dispatch({ changes, userEvent: 'input.tick', annotations: [isolateHistory.of('full'), ticked.of(true)] })
}

/** Ticks the box of the line at `pos`, or takes the tick away. @param {View} view @param {number} pos */
function tick(view, pos) {
  const one = canTick(view.state) ? tickAt(view.state, pos) : null
  if (one !== null) change(view, [one])
}

/** How long the key may wait until the text is read as far as it is selected, in milliseconds. */
const READ = 2000

/** The key for it: all boxes of the selected lines are ticked, or none when all of them were. @param {View} view */
function tickLines(view) {
  if (view.state.readOnly) return false
  // All of them or none: of a long selection a part would be ticked, and nobody would see that.
  if (!forceParsing(view, Math.max(...view.state.selection.ranges.map((r) => r.to)), READ)) return true
  const { state } = view
  /** @type {Set<number>} */
  const boxes = new Set()
  for (const { from, to } of state.selection.ranges) {
    // Of a line at whose start the selection ends nothing is selected.
    for (let at = from; at < to || at === from;) {
      const line = state.doc.lineAt(at)
      const { box } = readLine(state, line)
      if (box >= 0) boxes.add(box)
      at = line.to + 1
    }
  }
  const all = [...boxes]
  if (all.length === 0) return false
  const insert = all.every((b) => isTicked(state, b)) ? ' ' : 'x'
  change(view, all.map((from) => ({ from, to: from + 1, insert })))
  return true
}

const drawing = ViewPlugin.fromClass(class {
  /** @param {View} view */
  constructor(view) {
    this.view = view
    this.ends = new AbortController()
    /** The mouse button is down: what shows stays as it is, so that nothing moves away under the mouse. */
    this.held = false
    this.focused = this.hasKeys()
    /** Where marks show. */
    this.shown = this.where()
    this.decorations = drawn(view.state, view.visibleRanges, this.shown)

    const { signal } = this.ends
    const press = (/** @type {MouseEvent} */ e) => {
      // In the properties nothing of the text is under the mouse, and drawing anew would take away what one selects there in Safari.
      if (e.button === 0 && !(e.target instanceof Element && e.target.closest('.md-props'))) this.held = true
    }
    const release = () => {
      if (!this.held) return
      this.held = false
      view.dispatch({ effects: again.of(null) })
    }
    // Before the editor hears of it, since a press gives it the keys; and after it, on the window, for its last word on the selection.
    view.scrollDOM.addEventListener('mousedown', press, { capture: true, signal })
    for (const end of ['mouseup', 'dragend', 'blur']) addEventListener(end, release, { signal })
    // Released outside of the window.
    addEventListener('mousemove', (e) => e.buttons === 0 && release(), { signal })

    // Not at once: the keys also move while the editor is in the middle of an update.
    const keys = () => queueMicrotask(() => {
      if (signal.aborted || this.focused === this.hasKeys()) return
      this.focused = !this.focused
      view.dispatch({ effects: again.of(null) })
    })
    for (const e of ['focusin', 'focusout']) view.dom.addEventListener(e, keys, { signal })
    for (const e of ['focus', 'blur']) addEventListener(e, keys, { signal })
  }

  /** The keys are in the text, or beside it in the find bar, whose hit may lie in a mark. */
  hasKeys() {
    return document.hasFocus() && this.view.dom.contains(document.activeElement)
  }

  /** @returns {readonly Part[]} */
  where() {
    const { state } = this.view
    const shows = this.focused && state.field(placed) && state.facet(EditorView.editable)
    return shows ? state.selection.ranges.map(({ from, to }) => ({ from, to })) : []
  }

  /** @param {import('/sdk/1/editor.js').view.ViewUpdate} u */
  update(u) {
    const other = u.docChanged || u.selectionSet || u.startState.field(folded) !== u.state.field(folded)
      || u.startState.field(placed) !== u.state.field(placed)
      || u.transactions.some((tr) => tr.reconfigured || tr.effects.some((e) => e.is(again) || e.is(heard)))
    if (!other && !u.viewportChanged && syntaxTree(u.startState) === syntaxTree(u.state)) return
    if (!this.held) this.shown = this.where()
    else if (u.docChanged) {
      this.shown = this.shown.map(({ from, to }) => ({ from: u.changes.mapPos(from, -1), to: u.changes.mapPos(to, 1) }))
    }
    this.decorations = drawn(u.state, u.view.visibleRanges, this.shown)
  }

  destroy() {
    this.ends.abort()
  }
}, {
  decorations: (p) => p.decorations,
  eventHandlers: {
    // `- [ ]` stands for its box: a press there is the box's, and leaves the caret where it is.
    mousedown: (e) => {
      if (e.button !== 0 || e.shiftKey || !onTick(e)) return false
      e.preventDefault()
      return true
    },
    click: (e, view) => {
      const mark = onTick(e)
      if (e.button !== 0 || e.shiftKey || !mark) return false
      tick(view, view.posAtDOM(mark))
      return true
    },
  },
})
const onTick = (/** @type {Event} */ e) => (e.target instanceof Element ? e.target.closest('.md-tick') : null)

/**
 * The second press of a double click selects the word of the first: the marks that came in between may have moved it from under the mouse.
 */
const wordOfFirst = EditorView.mouseSelectionStyle.of((view, press) => {
  if (press.button !== 0 || press.detail !== 2 || press.shiftKey || press.altKey || press.metaKey || press.ctrlKey) return null
  // The first press on a link leaves the caret where it was.
  if (press.target instanceof Element && press.target.closest('.md-link:not(.md-on)')) return null
  const { main } = view.state.selection
  let word = main.empty ? view.state.wordAt(main.head) : null
  // Between words, or a sign: the editor knows what to take.
  if (word === null) return null
  return {
    get(now) {
      if (word === null) return view.state.selection
      const moved = Math.abs(now.clientX - press.clientX) + Math.abs(now.clientY - press.clientY)
      if (moved < 4) return EditorSelection.single(word.from, word.to)
      const pos = view.posAtCoords({ x: now.clientX, y: now.clientY }, false)
      const to = view.state.wordAt(pos) ?? EditorSelection.cursor(pos)
      return EditorSelection.single(to.from < word.from ? word.to : word.from, to.from < word.from ? to.from : Math.max(to.to, word.to))
    },
    update(u) {
      if (u.docChanged && word !== null) word = EditorSelection.range(u.changes.mapPos(word.from), u.changes.mapPos(word.to))
    },
  }
})

/**
 * What is typed over a selection, or beside the `…` of a folded part, goes straight into the text. The browser's own way is to change the
 * page, which is then read: and there the marks that hang beside a line, and what stands for a folded part, are elements that it takes for
 * lines or for letters.
 */
const typedOver = EditorView.domEventHandlers({
  beforeinput(e, view) {
    const { state } = view
    const { main, ranges } = state.selection
    if (e.inputType !== 'insertText' || !e.data || !e.cancelable || view.composing || state.readOnly) return false
    if (ranges.every((r) => r.empty && !besideFold(state, r.head))) return false
    const text = e.data
    const plainly = () => state.update(state.replaceSelection(text), { userEvent: 'input.type', scrollIntoView: true })
    // What waits for typed text, a bracket that wraps what is selected for one, has its turn as with the editor's own typing.
    if (!state.facet(EditorView.inputHandler).some((h) => h(view, main.from, main.to, text, plainly))) view.dispatch(plainly())
    return true
  },
})

/** The drawing, as an extension. */
export const drawnText = [
  // Last of all, so around the colours of the SDK and not cut up by them: one mark is one element.
  Prec.lowest(drawing),
  // Before the other keys: beside a table they enter it.
  drawnTables(),
  drawnProperties,
  // Before the double click, which is about words.
  following,
  asking,
  arrows,
  wordOfFirst,
  typedOver,
  atEdges,
  corners,
  folding,
  still,
  EditorView.perLineTextDirection.of(true),
  keymap.of([{ key: 'Mod-Enter', run: tickLines }]),
]
