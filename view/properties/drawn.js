// The properties in place of their lines, in Live and in Reading: one block that stands where the lines are. The rows in it are drawn by
// `part.js`, after each change of the document.

import * as sdk from '/sdk/1/editor.js'
import { closingIn, endIn } from '../live/lines.js'
import { placed } from '../live/placed.js'
import { canType } from '../tables/found.js'
import { draft, setDraft } from './draft.js'
import { escape } from './keys.js'
import { focusNew, Part, partOf } from './part.js'
import { recheck } from './say.js'
import { own, props, propsOf } from './state.js'
import { canUndo, recorded } from './steps.js'
import { read } from './yaml.js'

const { EditorState, Prec, Transaction } = sdk.state
const { Decoration, EditorView, ViewPlugin, WidgetType, keymap } = sdk.view

/** @typedef {import('../live/lines.js').State} State */
/** @typedef {import('../live/lines.js').View} View */

/** @type {WeakMap<HTMLElement, Part>} */
const shown = new WeakMap()

/** It is the same one for each text: what is in it changes by itself. */
class Drawn extends WidgetType {
  /** @param {boolean} fixed */
  constructor(fixed) {
    super()
    this.fixed = fixed
    this.high = -1
  }

  /** @param {Drawn} other @override */
  eq(other) {
    return this === other
  }

  /** @override */
  get estimatedHeight() {
    return this.high
  }

  /** What happens here is its own, and not the text's; as with tables, but for commands where nobody types. @param {Event} e @override */
  ignoreEvent(e) {
    return !(this.fixed && e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || /^(F\d+|Backspace|Delete)$/.test(e.key)))
  }

  /** @param {View} view @override */
  toDOM(view) {
    const part = new Part(view, this.fixed)
    shown.set(part.dom, part)
    // Nothing is laid out yet.
    queueMicrotask(() => part.fit())
    return part.dom
  }

  /** The place of a value on the screen, for agentloft's button to add a note. @param {HTMLElement} dom @param {number} pos @override */
  coordsAt(dom, pos) {
    const part = shown.get(dom)
    const view = part?.is.shut ? undefined : part?.at(pos)
    const at = view === undefined ? dom : pos <= view.row.key.to ? view.name ?? view.dom : view.field?.dom ?? view.dom
    const { left, top, bottom } = at.getBoundingClientRect()
    return { left, right: left, top, bottom }
  }

  /** @param {HTMLElement} dom @override */
  destroy(dom) {
    shown.get(dom)?.destroy()
  }
}
const [LIVE, STILL] = [new Drawn(false), new Drawn(true)]

/** Where the block is in the text. @param {State} state */
function drawn(state) {
  const now = propsOf(state)
  const way = canType(state) ? state.field(draft) : null
  const widget = canType(state) ? LIVE : STILL
  if (now !== null) return Decoration.set(Decoration.replace({ widget, block: true }).range(0, now.end))
  if (way === null) return Decoration.none
  // The dashes that somebody typed are the first ones of the properties.
  if (way === 'dash') return Decoration.set(Decoration.replace({ widget, block: true }).range(0, state.doc.line(1).to))
  return Decoration.set(Decoration.widget({ widget, block: true, side: -1 }).range(0))
}

/** Three dashes on the first line begin the properties: what comes next is the name of the first. */
const dashes = EditorState.transactionExtender.of((tr) => {
  if (!tr.docChanged || !tr.isUserEvent('input.type') || tr.annotation(own) || !canType(tr.startState)) return null
  const line = tr.newDoc.line(1)
  if (line.text !== '---' || tr.startState.doc.line(1).text === '---' || tr.newSelection.main.head !== line.to) return null
  if (tr.startState.field(props).end > 0) return null
  // With them the lines below may be properties again.
  return areRows(tr.newDoc) ? null : { effects: setDraft.of('dash') }
})

/** Whether a text that begins with three dashes has properties there, however long. @param {State['doc']} doc */
function areRows(doc) {
  const end = closingIn(doc)
  if (end === 0) return false
  const { rows, wrong } = read(doc.sliceString(0, end))
  return wrong === null && rows.length > 0
}

/**
 * While the first property is being named another program may write some:
 * then the new one is one more of them, and never a second block.
 */
const joined = EditorState.transactionExtender.of((tr) => {
  if (!tr.docChanged || tr.annotation(Transaction.addToHistory) !== false || tr.startState.field(draft, false) !== 'dash') return null
  const { newDoc } = tr
  const inner = belowDashes(newDoc)
  if (inner === null || inner === belowDashes(tr.startState.doc)) return null
  // It is no place to put a name when it cannot be read. The one that is typed goes, and the page says so.
  return { effects: setDraft.of(endIn(newDoc) > 0 && (inner === '' || areRows(newDoc)) ? 'add' : null) }
})

/** What stands between the first dashes and the next ones, null without those. @param {State['doc']} doc */
function belowDashes(doc) {
  const end = closingIn(doc)
  return end === 0 ? null : doc.sliceString(doc.line(2).from, doc.lineAt(end).from)
}

/**
 * Whether what is there after a replacement has the same rows, each still one that is read.
 * @param {import('./state.js').Props} was @param {string} text
 */
function sound({ text: before, read: had }, text) {
  const ends = (/** @type {string} */ s) => [s.slice(0, s.indexOf('\n')), s.slice(s.lastIndexOf('\n') + 1)].join('\n')
  const { rows, wrong } = read(text)
  const poor = (/** @type {import('./yaml.js').Row | undefined} */ r) => r?.type === 'raw' || r?.type === 'comment'
  return wrong === null && had !== null && rows.length === had.rows.length && ends(text) === ends(before)
    && rows.every((r, n) => poor(r) === poor(had.rows[n]))
}

/**
 * What is typed or deleted beside the properties leaves them whole: their lines are not on the page, so nobody means them. All of them may
 * go, with what is selected around them; and the find bar may replace words in them, as long as the rows can still be read.
 */
const whole = EditorState.transactionFilter.of((tr) => {
  const now = tr.docChanged ? propsOf(tr.startState) : null
  if (now === null || tr.annotation(own) || tr.annotation(Transaction.addToHistory) === false) return tr
  const { end } = now
  let [touches, around] = [false, false]
  tr.changes.iterChangedRanges((from, to) => {
    if (from > end) return
    touches = true
    around ||= from === 0 && to >= end
  }, true)
  if (!touches || around) return tr
  // What comes right behind them, on a line of its own, is not in them.
  if (endIn(tr.newDoc) === end && tr.newDoc.sliceString(0, end) === now.text) return tr
  if (!tr.isUserEvent('input.replace')) return []
  const text = tr.newDoc.sliceString(0, tr.changes.mapPos(end, 1))
  if (sound(now, text)) return tr
  /** @type {{ from: number, to: number, insert: import('/sdk/1/editor.js').state.Text }[]} */
  const below = []
  tr.changes.iterChanges((from, to, _a, _b, insert) => { if (from > end) below.push({ from, to, insert }) }, true)
  return below.length === 0 ? [] : { changes: below, userEvent: 'input.replace.all', scrollIntoView: tr.scrollIntoView }
})

/** Whether the keys are in the part, before the page is drawn anew. */
const keeper = ViewPlugin.define((view) => ({
  had: false,
  update() {
    this.had = partOf(view)?.hasKeys() ?? false
  },
}))

/** The text has the keys, and its selection is in the properties: the keys are theirs. @param {View} view */
function settle(view) {
  if (!view.hasFocus || view.composing || !view.state.field(placed) || !canType(view.state)) return
  partOf(view)?.settle()
}

/** @param {View} view @param {'line' | 'side'} by @returns {boolean} */
function up(view, by) {
  const { state } = view
  const { main, ranges } = state.selection
  const part = partOf(view)
  if (part === undefined || !main.empty || ranges.length > 1 || !canType(state)) return false
  const line = state.doc.lineAt(main.head)
  if (line.from !== part.is.end + 1 || part.is.end === 0) return false
  const next = by === 'side' ? main.head : view.moveVertically(main, false).head
  // On the first of the lines that this one is broken into, or at the very start of it.
  if (by === 'side' ? main.head !== line.from : next >= line.from && next !== main.head) return false
  if (part.is.shut) part.fold.focus()
  else if (part.broken !== null) part.broken.take({ anchor: part.is.end, head: part.is.end })
  else if (part.rows.length > 0) part.goTo(part.rows.length - 1)
  else part.more?.focus()
  return true
}

/** The part of the properties, as an extension of what is drawn. */
export const drawnProperties = [
  EditorView.decorations.compute([props, draft, EditorState.readOnly, EditorView.editable], drawn),
  EditorView.atomicRanges.of((view) => drawn(view.state)),
  EditorView.editorAttributes.compute(['selection', props], (state) => {
    const now = propsOf(state)
    const { from, to } = state.selection.main
    return now !== null && to <= now.end && (from > 0 || to < now.end) ? { class: 'md-in-props' } : {}
  }),
  dashes,
  joined,
  recorded(false),
  whole,
  keeper,
  EditorView.updateListener.of((u) => {
    const { view } = u
    const had = view.plugin(keeper)?.had ?? false
    const part = partOf(view)
    part?.after(u, had)
    if (u.transactions.some((tr) => tr.docChanged && tr.annotation(Transaction.addToHistory) === false)) recheck(canUndo)
    if (part?.new && u.startState.field(draft, false) !== 'dash' && u.state.field(draft) === 'dash') focusNew(view)
    // The last one went, with all that had the keys.
    else if (had && part === undefined && document.activeElement === document.body) view.focus()
    else if (u.docChanged || u.selectionSet || u.focusChanged || u.startState.field(placed) !== u.state.field(placed)
      || u.transactions.some((tr) => tr.reconfigured)) settle(view)
  }),
  EditorView.domEventHandlers({
    // Who types in a file that has nothing else writes its first line. The browser has no place for the letter,
    // and says nothing but the key.
    keydown(e, view) {
      const [end, { doc, selection }] = [partOf(view)?.is.end ?? 0, view.state]
      if (end === 0 || end !== doc.length || !canType(view.state) || !selection.main.empty) return false
      if ([...e.key].length !== 1 || e.ctrlKey || e.metaKey || e.isComposing || e.keyCode === 229) return false
      view.dispatch({
        changes: { from: end, insert: `\n${e.key}` }, selection: { anchor: end + 1 + e.key.length }, scrollIntoView: true,
        userEvent: 'input.type', annotations: own.of(true),
      })
      return true
    },
  }),
  EditorView.domEventObservers({
    // Not at once: the press that brought the keys says a moment later where the caret goes.
    focus: (_, view) => void queueMicrotask(() => settle(view)),
  }),
  // A place in the properties is asked to be seen: its row is.
  EditorView.scrollHandler.of((view, range, how) => {
    const part = partOf(view)
    if (part === undefined || range.head > part.is.end || part.is.end === 0) return false
    part.reveal(part.is.shut || part.broken ? part.dom : part.at(range.head)?.dom ?? part.head, /** @type {any} */ (how))
    return true
  }),
  Prec.highest(keymap.of([
    { key: 'ArrowUp', run: (view) => up(view, 'line') },
    { key: 'ArrowLeft', run: (view) => up(view, 'side') },
    // The SDK's editor hears this key before a field does.
    { key: 'Escape', run: (view) => escape(partOf(view)) },
  ])),
]
