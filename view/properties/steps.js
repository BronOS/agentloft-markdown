// Undo and Redo in the properties. The editor takes its steps back by their places in the text, wherever those are by now: when another
// program wrote there since, a step could land in another property. So each step remembers the rows that it was about, and one that would
// do anything else is passed over.

import * as sdk from '/sdk/1/editor.js'
import { endOf, hidesProperties } from '../live/lines.js'
import { differ, isStep } from './check.js'
import { toast } from './say.js'

const { invertedEffects } = sdk.commands
const { EditorState, StateEffect, StateField, Transaction } = sdk.state

/** @typedef {import('/sdk/1/editor.js').state.Transaction} Step */
/** @typedef {import('/sdk/1/editor.js').state.EditorState['doc']} Doc */
/**
 * @typedef {object} About
 * @property {readonly string[]} was the rows that it changes, as they are written
 * @property {readonly string[]} now what they are after it
 * @property {number} at how often others had written there
 * @property {boolean} inside it changes nothing below the properties
 * @property {boolean} dashes it is about the first dashes alone, which nothing closes yet
 * @property {boolean} loose it was made in Source, where a step is one of the text, as in any editor
 */

/** @type {import('/sdk/1/editor.js').state.StateEffectType<About>} */
const about = StateEffect.define()

/** @param {Doc} doc */
const headOf = (doc) => doc.sliceString(0, endOf(doc))
/** @param {Step} tr */
const isOuter = (tr) => tr.docChanged && tr.annotation(Transaction.addToHistory) === false
/** @param {Step} tr */
const isBack = (tr) => tr.isUserEvent('undo') || tr.isUserEvent('redo')

/** How often another program wrote to the properties, or where some may be. */
const written = StateField.define({
  create: () => 0,
  update: (was, tr) => {
    if (!isOuter(tr)) return was
    const [end, now] = [endOf(tr.startState.doc), endOf(tr.newDoc)]
    return end === 0 || end !== now || tr.changes.touchesRange(0, end) ? was + 1 : was
  },
})

/** Whether it changes only what is in the properties, or takes or brings all of them with the line break below. @param {Step} tr */
function isInside(tr) {
  const [end, now] = [endOf(tr.startState.doc), endOf(tr.newDoc)].map((n) => (n === 0 ? 0 : n + 1))
  let all = true
  tr.changes.iterChangedRanges((_a, a, _b, b) => { all &&= a <= /** @type {number} */ (end) && b <= /** @type {number} */ (now) })
  return all
}

/** @param {Step} tr */
const isDashes = ({ startState: { doc: was }, newDoc: now }) =>
  endOf(was) + endOf(now) === 0 && hidesProperties(was) !== hidesProperties(now)

/** What each step remembers. */
export const steps = [
  written,
  invertedEffects.of((tr) => tr.effects.filter((e) => e.is(about)).map((e) => {
    const { was, now, inside, dashes, loose } = /** @type {About} */ (e.value)
    return about.of({ was: now, now: was, at: tr.startState.field(written), inside, dashes, loose })
  })),
]

/** Each step that touches them is one of these. @param {boolean} loose */
export const recorded = (loose) => EditorState.transactionExtender.of((tr) => {
  if (!tr.docChanged || isOuter(tr) || isBack(tr)) return null
  const { doc } = tr.startState
  // The first dashes may stand alone yet: a row is put in right behind them.
  const alone = endOf(doc) === 0
  if (!tr.changes.touchesRange(0, alone ? doc.line(1).to : endOf(doc))) return null
  if (alone && endOf(tr.newDoc) === 0 && !isDashes(tr)) return null
  const at = tr.startState.field(written)
  if (loose) return { effects: about.of({ was: [], now: [], at, inside: false, dashes: false, loose }) }
  const rows = differ(headOf(doc), headOf(tr.newDoc))
  return { effects: about.of({ ...rows, at, inside: isInside(tr), dashes: isDashes(tr), loose }) }
})

/** Whether it is a step back or on again that would do something else than its act did. @param {Step} tr */
export function strays(tr) {
  if (!isBack(tr)) return false
  const acts = tr.effects.filter((e) => e.is(about)).map((e) => /** @type {About} */ (e.value))
  const [was, now] = [tr.startState.doc, tr.newDoc]
  // It was one below them, and is among them now.
  if (acts.length === 0) return endOf(was) > 0 && tr.changes.touchesRange(0, endOf(was))
  if (acts.some((a) => a.loose) || acts.every((a) => a.at === tr.startState.field(written))) return false
  if (acts.every((a) => a.dashes)) return !isDashes(tr)
  // Nothing of it is left.
  if (!tr.docChanged || (acts.every((a) => a.inside) && !isInside(tr))) return true
  return hidesProperties(now) || (hidesProperties(was) && endOf(now) > 0) || !isStep(headOf(was), headOf(now), acts)
}

/** The step is behind, so that the one before it can be taken; and the text is what it was. @param {Step} tr @returns {Step[]} */
export function passOver(tr) {
  const { doc, selection } = tr.startState
  queueMicrotask(() => toast(`Not ${tr.isUserEvent('undo') ? 'undone' : 'done again'}: the properties changed in the file meanwhile`))
  return [tr, tr.state.update({
    changes: tr.changes.invert(doc), selection, annotations: Transaction.addToHistory.of(false), filter: false,
  })]
}

/** Whether Undo would do what it says. @param {import('../live/lines.js').View} view */
export function canUndo({ state }) {
  let can = false
  sdk.commands.undo({ state, dispatch: (tr) => { can = !strays(tr) } })
  return can
}
